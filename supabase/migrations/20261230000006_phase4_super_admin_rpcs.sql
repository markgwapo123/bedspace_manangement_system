-- BoardMate Phase 04: Super Admin RPCs & User Mutation Hardening
-- Security invariants:
--   - Every admin_* RPC checks public.is_super_admin() first and raises 42501 otherwise
--   - All SECURITY DEFINER functions use SET search_path = '' and NEVER inspect current_user
--   - Rejects NaN, +/-Infinity, overflow, and >2 decimal places on p_amount
--   - Calendar-month arithmetic (interval '1 month' * p_months) in the landlord's timezone
--   - Per-landlord advisory lock serializes concurrent subscription mutations
--   - Protects ALL SUPER_ADMIN accounts (self and peers) from suspension/disablement
--   - Direct PostgREST UPDATE on public.users cannot bypass audited RPCs for role/account_status

-- ============================================================================
-- 1. Platform Summary KPIs (All-Time Server Aggregation)
-- ============================================================================

create or replace function public.admin_get_platform_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_total_landlords bigint;
  v_trial_active bigint;
  v_paid_active bigint;
  v_expired_or_disabled bigint;
  v_total_properties bigint;
  v_total_rooms bigint;
  v_active_tenants bigint;
  v_total_revenue numeric;
  v_tx_by_type jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Super Admin privileges required' using errcode = '42501';
  end if;

  select
    count(*),
    count(*) filter (where s.status = 'TRIAL' and v_now < s.trial_ends_at),
    count(*) filter (
      where s.status = 'ACTIVE'
        and (s.current_period_ends_at is null or v_now < s.current_period_ends_at)
    ),
    count(*) filter (
      where s.id is null
        or s.status in ('EXPIRED', 'DISABLED')
        or (s.status = 'TRIAL' and v_now >= s.trial_ends_at)
        or (s.status = 'ACTIVE' and s.current_period_ends_at is not null and v_now >= s.current_period_ends_at)
    )
    into v_total_landlords, v_trial_active, v_paid_active, v_expired_or_disabled
    from public.landlord_profiles lp
    left join public.subscriptions s on s.landlord_id = lp.id;

  select count(*) into v_total_properties from public.properties;
  select count(*) into v_total_rooms from public.rooms;
  select count(*) into v_active_tenants from public.tenants where status = 'ACTIVE';
  select coalesce(sum(amount), 0) into v_total_revenue from public.platform_transactions;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'type', grouped.transaction_type,
        'count', grouped.cnt,
        'amount', grouped.total_amt
      )
      order by grouped.transaction_type
    ),
    '[]'::jsonb
  )
    into v_tx_by_type
    from (
      select transaction_type, count(*)::bigint as cnt, coalesce(sum(amount), 0) as total_amt
        from public.platform_transactions
       group by transaction_type
    ) grouped;

  return jsonb_build_object(
    'total_landlords', v_total_landlords,
    'trial_subscriptions', v_trial_active,
    'active_subscriptions', v_paid_active,
    'expired_or_disabled_subscriptions', v_expired_or_disabled,
    'total_properties', v_total_properties,
    'total_rooms', v_total_rooms,
    'active_tenants', v_active_tenants,
    'total_revenue', v_total_revenue,
    'transactions_by_type', v_tx_by_type
  );
end;
$$;

-- ============================================================================
-- 2. Aggregated Landlord & Subscription Monitoring List (zero N+1)
-- ============================================================================

create or replace function public.admin_list_landlords()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_rows jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Super Admin privileges required' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'landlord_id', lp.id,
        'user_id', u.id,
        'business_name', lp.business_name,
        'owner_name', u.full_name,
        'owner_email', u.email,
        'account_status', u.account_status,
        'timezone', lp.timezone,
        'subscription_status', coalesce(s.status::text, 'EXPIRED'),
        'subscription_active', coalesce(
          (s.status = 'TRIAL' and v_now < s.trial_ends_at)
          or (
            s.status = 'ACTIVE'
            and (s.current_period_ends_at is null or v_now < s.current_period_ends_at)
          ),
          false
        ),
        'plan_name', coalesce(s.plan_name, 'NONE'),
        'trial_ends_at', s.trial_ends_at,
        'current_period_ends_at', s.current_period_ends_at,
        'property_count', coalesce(p_stats.cnt, 0),
        'room_count', coalesce(r_stats.cnt, 0),
        'active_tenant_count', coalesce(t_stats.cnt, 0),
        'created_at', lp.created_at
      )
      order by lp.created_at desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.landlord_profiles lp
    join public.users u on u.id = lp.user_id
    left join public.subscriptions s on s.landlord_id = lp.id
    left join (
      select landlord_id, count(*)::integer as cnt
        from public.properties
       group by landlord_id
    ) p_stats on p_stats.landlord_id = lp.id
    left join (
      select landlord_id, count(*)::integer as cnt
        from public.rooms
       group by landlord_id
    ) r_stats on r_stats.landlord_id = lp.id
    left join (
      select landlord_id, count(*)::integer as cnt
        from public.tenants
       where status = 'ACTIVE'
       group by landlord_id
    ) t_stats on t_stats.landlord_id = lp.id;

  return v_rows;
end;
$$;

-- ============================================================================
-- 3. Manual Subscription Activation / Renewal / Reactivation
-- ============================================================================

create or replace function public.admin_activate_subscription(
  p_landlord_id uuid,
  p_months integer,
  p_plan_name text default 'STANDARD',
  p_amount numeric default 0,
  p_reference_number text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
  v_now timestamptz := now();
  v_plan text := trim(coalesce(p_plan_name, ''));
  v_ref text := nullif(trim(coalesce(p_reference_number, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_tz text;
  v_sub record;
  v_sub_id uuid;
  v_tx_type public.platform_transaction_type;
  v_base_start timestamptz;
  v_period_start timestamptz;
  v_new_end timestamptz;
begin
  if not public.is_super_admin() then
    raise exception 'Super Admin privileges required' using errcode = '42501';
  end if;

  if p_landlord_id is null then
    raise exception 'Landlord ID is required' using errcode = '22023';
  end if;

  if p_months is null or p_months < 1 or p_months > 36 then
    raise exception 'Subscription duration must be between 1 and 36 months'
      using errcode = '22023';
  end if;

  -- Rejects NaN, +/-Infinity, negative values, numeric(12,2) overflow, and >2 decimals
  if p_amount is null or not (p_amount between 0 and 9999999999.99) or round(p_amount, 2) <> p_amount then
    raise exception 'Amount must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if length(v_plan) = 0 or length(v_plan) > 60 then
    raise exception 'Plan name is required and must be 60 characters or fewer'
      using errcode = '22023';
  end if;

  if v_ref is not null and length(v_ref) > 120 then
    raise exception 'Reference number must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if v_notes is not null and length(v_notes) > 500 then
    raise exception 'Notes must be 500 characters or fewer'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_landlord_id::text, 0)
  );

  select lp.timezone
    into v_tz
    from public.landlord_profiles lp
   where lp.id = p_landlord_id;

  if not found then
    raise exception 'Landlord profile not found' using errcode = 'P0002';
  end if;

  if v_tz is null or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    v_tz := 'Asia/Manila';
  end if;

  select *
    into v_sub
    from public.subscriptions s
   where s.landlord_id = p_landlord_id
     for update;

  if not found then
    v_tx_type := 'ACTIVATION';
    v_base_start := v_now;
    v_period_start := v_now;
    v_new_end := ((v_base_start at time zone v_tz) + (interval '1 month' * p_months)) at time zone v_tz;

    insert into public.subscriptions (
      landlord_id,
      plan_name,
      status,
      trial_starts_at,
      trial_ends_at,
      current_period_starts_at,
      current_period_ends_at,
      activated_by,
      activated_at,
      notes
    )
    values (
      p_landlord_id,
      v_plan,
      'ACTIVE',
      v_now,
      v_now + interval '1 second',
      v_period_start,
      v_new_end,
      v_admin_id,
      v_now,
      v_notes
    )
    returning id into v_sub_id;
  else
    v_sub_id := v_sub.id;

    if v_sub.status = 'ACTIVE'
       and (v_sub.current_period_ends_at is null or v_sub.current_period_ends_at > v_now) then
      v_tx_type := 'RENEWAL';
      v_base_start := coalesce(v_sub.current_period_ends_at, v_now);
      v_period_start := coalesce(v_sub.current_period_starts_at, v_now);
    elsif v_sub.status in ('EXPIRED', 'DISABLED')
          or (v_sub.status = 'TRIAL' and v_now >= v_sub.trial_ends_at)
          or (v_sub.status = 'ACTIVE' and v_sub.current_period_ends_at is not null and v_now >= v_sub.current_period_ends_at) then
      v_tx_type := 'REACTIVATION';
      v_base_start := v_now;
      v_period_start := v_now;
    else
      v_tx_type := 'ACTIVATION';
      v_base_start := v_now;
      v_period_start := v_now;
    end if;

    v_new_end := ((v_base_start at time zone v_tz) + (interval '1 month' * p_months)) at time zone v_tz;

    update public.subscriptions
       set plan_name = v_plan,
           status = 'ACTIVE',
           current_period_starts_at = v_period_start,
           current_period_ends_at = v_new_end,
           activated_by = v_admin_id,
           activated_at = v_now,
           expired_at = null,
           disabled_at = null,
           notes = coalesce(v_notes, notes)
     where id = v_sub_id;
  end if;

  insert into public.platform_transactions (
    landlord_id,
    subscription_id,
    amount,
    currency,
    transaction_type,
    reference_number,
    notes,
    recorded_by
  )
  values (
    p_landlord_id,
    v_sub_id,
    p_amount,
    'PHP',
    v_tx_type,
    v_ref,
    v_notes,
    v_admin_id
  );

  perform public.write_audit_log(
    v_admin_id,
    'SUPER_ADMIN',
    p_landlord_id,
    'SUBSCRIPTION_' || v_tx_type::text,
    'subscriptions',
    v_sub_id,
    jsonb_build_object(
      'plan_name', v_plan,
      'months', p_months,
      'amount', p_amount,
      'reference_number', v_ref,
      'current_period_ends_at', v_new_end
    )
  );

  return jsonb_build_object(
    'subscription_id', v_sub_id,
    'status', 'ACTIVE',
    'transaction_type', v_tx_type,
    'current_period_ends_at', v_new_end
  );
end;
$$;

-- ============================================================================
-- 4. Disable Landlord Subscription (Idempotent; Preserves All Business Records)
-- ============================================================================

create or replace function public.admin_disable_subscription(
  p_landlord_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
  v_now timestamptz := now();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_sub record;
begin
  if not public.is_super_admin() then
    raise exception 'Super Admin privileges required' using errcode = '42501';
  end if;

  if p_landlord_id is null then
    raise exception 'Landlord ID is required' using errcode = '22023';
  end if;

  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_landlord_id::text, 0)
  );

  select s.id, s.status
    into v_sub
    from public.subscriptions s
   where s.landlord_id = p_landlord_id
     for update;

  if not found then
    raise exception 'Subscription not found for landlord' using errcode = 'P0002';
  end if;

  if v_sub.status = 'DISABLED' then
    return jsonb_build_object(
      'subscription_id', v_sub.id,
      'status', 'DISABLED'
    );
  end if;

  update public.subscriptions
     set status = 'DISABLED',
         disabled_at = v_now,
         notes = coalesce(v_reason, notes)
   where id = v_sub.id;

  perform public.write_audit_log(
    v_admin_id,
    'SUPER_ADMIN',
    p_landlord_id,
    'SUBSCRIPTION_DISABLED',
    'subscriptions',
    v_sub.id,
    jsonb_build_object('reason', v_reason)
  );

  return jsonb_build_object(
    'subscription_id', v_sub.id,
    'status', 'DISABLED'
  );
end;
$$;

-- ============================================================================
-- 5. Update User Account Status (Protects ALL SUPER_ADMIN Accounts; Idempotent)
-- ============================================================================

create or replace function public.admin_set_user_account_status(
  p_user_id uuid,
  p_account_status public.account_status,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_target_role public.user_role;
  v_old_status public.account_status;
  v_landlord_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Super Admin privileges required' using errcode = '42501';
  end if;

  if p_user_id is null or p_account_status is null then
    raise exception 'User ID and account status are required' using errcode = '22023';
  end if;

  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer' using errcode = '22023';
  end if;

  select u.role, u.account_status
    into v_target_role, v_old_status
    from public.users u
   where u.id = p_user_id
     for update;

  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  if v_target_role = 'SUPER_ADMIN' and p_account_status <> 'ACTIVE' then
    raise exception 'Super Admin accounts cannot be suspended or disabled via the portal'
      using errcode = '42501';
  end if;

  if v_old_status = p_account_status then
    return jsonb_build_object(
      'user_id', p_user_id,
      'account_status', p_account_status
    );
  end if;

  update public.users
     set account_status = p_account_status
   where id = p_user_id;

  select lp.id
    into v_landlord_id
    from public.landlord_profiles lp
   where lp.user_id = p_user_id;

  perform public.write_audit_log(
    v_admin_id,
    'SUPER_ADMIN',
    v_landlord_id,
    'USER_ACCOUNT_STATUS_CHANGED',
    'users',
    p_user_id,
    jsonb_build_object(
      'previous_status', v_old_status,
      'new_status', p_account_status,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'account_status', p_account_status
  );
end;
$$;

-- ============================================================================
-- 6. Tighten guard_user_profile_update so direct client UPDATEs never bypass
--    audited admin_set_user_account_status or alter roles (SECURITY INVOKER)
-- ============================================================================

create or replace function public.guard_user_profile_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or auth.role() = 'service_role' then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.role is distinct from old.role
     or new.account_status is distinct from old.account_status
     or new.email_verified_at is distinct from old.email_verified_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Restricted user fields must be updated via audited server RPCs'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_user_profile_update() from public, anon;
revoke all on function public.admin_get_platform_summary() from public, anon;
revoke all on function public.admin_list_landlords() from public, anon;
revoke all on function public.admin_activate_subscription(uuid, integer, text, numeric, text, text) from public, anon;
revoke all on function public.admin_disable_subscription(uuid, text) from public, anon;
revoke all on function public.admin_set_user_account_status(uuid, public.account_status, text) from public, anon;

grant execute on function public.admin_get_platform_summary() to authenticated;
grant execute on function public.admin_list_landlords() to authenticated;
grant execute on function public.admin_activate_subscription(uuid, integer, text, numeric, text, text) to authenticated;
grant execute on function public.admin_disable_subscription(uuid, text) to authenticated;
grant execute on function public.admin_set_user_account_status(uuid, public.account_status, text) to authenticated;
