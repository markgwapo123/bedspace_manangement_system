-- BoardMate Phase 04 Fix Migration:
-- 1. Explicitly grants least-privilege table permissions to `authenticated` across all 15 tables
--    (fixes HTTP 403 / 42501 permission denied on PostgREST direct queries like /rest/v1/audit_logs
--    in Supabase projects where default public-table grants are restricted; RLS enforces row access).
-- 2. Filters admin_get_platform_summary() and admin_list_landlords() to u.role = 'LANDLORD'
--    so accounts promoted to SUPER_ADMIN do not appear in the Landlord directory or KPIs.

grant usage on schema public to anon, authenticated;

-- Least-privilege table grants for authenticated (zero grants for anon; RLS governs all rows)
grant select, update on table public.users to authenticated;
grant select, update on table public.landlord_profiles to authenticated;
grant select, insert, update on table public.subscriptions to authenticated;
grant select, insert, update on table public.properties to authenticated;
grant select, insert, update on table public.rooms to authenticated;
grant select, insert, update on table public.tenants to authenticated;
grant select, insert, update on table public.invitations to authenticated;
grant select, insert, update on table public.rental_bills to authenticated;
grant select on table public.payments to authenticated;
grant select on table public.payment_allocations to authenticated;
grant select, insert, update on table public.expenses to authenticated;
grant select, insert, update on table public.notifications to authenticated;
grant select, insert, update, delete on table public.announcements to authenticated;
grant select, insert on table public.platform_transactions to authenticated;
grant select on table public.audit_logs to authenticated;

-- Exclude promoted SUPER_ADMIN accounts from Landlord KPIs and directory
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
    join public.users u on u.id = lp.user_id
    left join public.subscriptions s on s.landlord_id = lp.id
   where u.role = 'LANDLORD';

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
    ) t_stats on t_stats.landlord_id = lp.id
   where u.role = 'LANDLORD';

  return v_rows;
end;
$$;

revoke all on function public.admin_get_platform_summary() from public, anon;
revoke all on function public.admin_list_landlords() from public, anon;
grant execute on function public.admin_get_platform_summary() to authenticated;
grant execute on function public.admin_list_landlords() to authenticated;
