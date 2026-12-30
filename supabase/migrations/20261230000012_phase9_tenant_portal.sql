-- BoardMate Phase 09: Tenant Portal RPCs (Strict Tenant Isolation & Read-Only Mode)
-- Security & Privacy Invariants:
--   - All 4 RPCs use SECURITY DEFINER, SET search_path = '', and NEVER inspect current_user
--   - Every RPC verifies auth.uid() maps to an ACTIVE 'TENANT' row in public.users
--   - Zero client-supplied tenant_id or landlord_id; all rows strictly scoped to t.user_id = auth.uid()
--   - Never exposes landlord private profile/subscription billing, other rooms, or other tenants
--   - Historical bills, payments, allocations, and notifications remain readable when MOVED_OUT
--     or when landlord subscription is expired; profile contact edits are gated to active mode

-- ============================================================================
-- 1. Tenant Portal Overview (Profile, Active Room/Property, Summary, Next Bill, Recent Alerts)
-- ============================================================================

create or replace function public.tenant_get_portal_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user record;
  v_active_tenancy jsonb := null;
  v_summary jsonb;
  v_next_due_bill jsonb := null;
  v_recent_notifications jsonb := '[]'::jsonb;
  v_landlord_sub_active boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select u.id, u.full_name, u.email, u.phone, u.account_status
    into v_user
    from public.users u
   where u.id = v_uid
     and u.role = 'TENANT'
     and u.account_status = 'ACTIVE';

  if not found then
    raise exception 'Active tenant account required' using errcode = '42501';
  end if;

  v_landlord_sub_active := public.current_tenant_landlord_has_active_subscription();

  select jsonb_build_object(
    'tenant_id', t.id,
    'status', t.status,
    'move_in_date', t.move_in_date,
    'rent_due_day', t.rent_due_day,
    'monthly_rent', t.monthly_rent,
    'security_deposit', t.security_deposit,
    'phone', t.phone,
    'address', t.address,
    'emergency_contact', t.emergency_contact,
    'landlord_subscription_active', v_landlord_sub_active,
    'property', jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'address', p.address,
      'description', p.description,
      'contact_phone', p.contact_phone,
      'contact_email', p.contact_email,
      'timezone', coalesce(tz.name, 'Asia/Manila')
    ),
    'room', case
      when r.id is null then null
      else jsonb_build_object(
        'id', r.id,
        'room_number', r.room_number,
        'room_type', r.room_type,
        'capacity', r.capacity,
        'monthly_rate', r.monthly_rate,
        'description', r.description
      )
    end
  )
    into v_active_tenancy
    from public.tenants t
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = t.landlord_id
    left join public.rooms r
      on r.id = t.room_id
     and r.landlord_id = t.landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
   where t.user_id = v_uid
     and t.status = 'ACTIVE'
   order by t.created_at desc
   limit 1;

  with my_bills as (
    select
      b.id,
      p.name as property_name,
      r.room_number,
      b.billing_period_start,
      b.billing_period_end,
      b.due_date,
      b.base_rent,
      b.adjustments,
      b.amount_due,
      b.amount_paid,
      b.balance,
      b.status,
      b.notes,
      b.created_at,
      (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date as local_today
    from public.tenants t
    join public.rental_bills b
      on b.tenant_id = t.id
     and b.landlord_id = t.landlord_id
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = b.landlord_id
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = b.landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where t.user_id = v_uid
      and b.status <> 'VOID'
  ),
  unread_alerts as (
    select count(*)::integer as cnt
      from public.tenants t
      join public.notifications n
        on n.tenant_id = t.id
       and n.landlord_id = t.landlord_id
     where t.user_id = v_uid
       and n.status = 'SENT'
       and n.read_at is null
  )
  select
    jsonb_build_object(
      'total_billed', coalesce(sum(mb.amount_due), 0),
      'total_paid', coalesce(sum(mb.amount_paid), 0),
      'outstanding_balance', coalesce(sum(mb.balance), 0),
      'overdue_bills', count(*) filter (where mb.balance > 0 and mb.due_date < mb.local_today)::integer,
      'open_bills', count(*) filter (where mb.balance > 0)::integer,
      'unread_notifications', (select cnt from unread_alerts)
    )
    into v_summary
    from my_bills mb;

  with my_open_bills as (
    select
      b.id,
      p.name as property_name,
      r.room_number,
      b.billing_period_start,
      b.billing_period_end,
      b.due_date,
      b.base_rent,
      b.adjustments,
      b.amount_due,
      b.amount_paid,
      b.balance,
      b.status,
      b.notes,
      b.created_at,
      (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date as local_today
    from public.tenants t
    join public.rental_bills b
      on b.tenant_id = t.id
     and b.landlord_id = t.landlord_id
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = b.landlord_id
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = b.landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where t.user_id = v_uid
      and b.status <> 'VOID'
      and b.balance > 0
    order by b.due_date asc, b.billing_period_start asc, b.id asc
    limit 1
  )
  select jsonb_build_object(
    'id', ob.id,
    'property_name', ob.property_name,
    'room_number', ob.room_number,
    'billing_period_start', ob.billing_period_start,
    'billing_period_end', ob.billing_period_end,
    'due_date', ob.due_date,
    'base_rent', ob.base_rent,
    'adjustments', ob.adjustments,
    'amount_due', ob.amount_due,
    'amount_paid', ob.amount_paid,
    'balance', ob.balance,
    'status', ob.status,
    'effective_status', case
      when ob.due_date < ob.local_today then 'OVERDUE'
      when ob.amount_paid > 0 then 'PARTIAL'
      else 'UNPAID'
    end,
    'days_overdue', case
      when ob.due_date < ob.local_today then (ob.local_today - ob.due_date)::integer
      else 0
    end,
    'notes', ob.notes,
    'created_at', ob.created_at
  )
    into v_next_due_bill
    from my_open_bills ob;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rn.id,
        'type', rn.type,
        'title', rn.title,
        'message', rn.message,
        'read_at', rn.read_at,
        'created_at', rn.created_at
      )
      order by rn.sent_at desc, rn.id desc
    ),
    '[]'::jsonb
  )
    into v_recent_notifications
    from (
      select n.id, n.type, n.title, n.message, n.read_at, n.sent_at, n.created_at
        from public.tenants t
        join public.notifications n
          on n.tenant_id = t.id
         and n.landlord_id = t.landlord_id
       where t.user_id = v_uid
         and n.status = 'SENT'
       order by n.sent_at desc, n.id desc
       limit 3
    ) rn;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'full_name', v_user.full_name,
      'email', v_user.email,
      'phone', v_user.phone,
      'account_status', v_user.account_status
    ),
    'active_tenancy', v_active_tenancy,
    'summary', v_summary,
    'next_due_bill', v_next_due_bill,
    'recent_notifications', v_recent_notifications
  );
end;
$$;

-- ============================================================================
-- 2. List Tenant Own Bills (Current & Historical, Timezone-Aware Overdue)
-- ============================================================================

create or replace function public.tenant_list_bills()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.users u
     where u.id = v_uid
       and u.role = 'TENANT'
       and u.account_status = 'ACTIVE'
  ) then
    raise exception 'Active tenant account required' using errcode = '42501';
  end if;

  with bill_calc as (
    select
      b.id,
      p.name as property_name,
      r.room_number,
      b.billing_period_start,
      b.billing_period_end,
      b.due_date,
      b.base_rent,
      b.adjustments,
      b.amount_due,
      b.amount_paid,
      b.balance,
      b.status,
      b.notes,
      b.created_at,
      (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date as local_today
    from public.tenants t
    join public.rental_bills b
      on b.tenant_id = t.id
     and b.landlord_id = t.landlord_id
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = b.landlord_id
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = b.landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where t.user_id = v_uid
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', bc.id,
        'property_name', bc.property_name,
        'room_number', bc.room_number,
        'billing_period_start', bc.billing_period_start,
        'billing_period_end', bc.billing_period_end,
        'due_date', bc.due_date,
        'base_rent', bc.base_rent,
        'adjustments', bc.adjustments,
        'amount_due', bc.amount_due,
        'amount_paid', bc.amount_paid,
        'balance', bc.balance,
        'status', bc.status,
        'effective_status', case
          when bc.status = 'VOID' then 'VOID'
          when bc.balance = 0 then 'PAID'
          when bc.due_date < bc.local_today then 'OVERDUE'
          when bc.amount_paid > 0 then 'PARTIAL'
          else 'UNPAID'
        end,
        'days_overdue', case
          when bc.status <> 'VOID' and bc.balance > 0 and bc.due_date < bc.local_today
            then (bc.local_today - bc.due_date)::integer
          else 0
        end,
        'notes', bc.notes,
        'created_at', bc.created_at
      )
      order by bc.due_date desc, bc.billing_period_start desc, bc.created_at desc, bc.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from bill_calc bc;

  return v_rows;
end;
$$;

-- ============================================================================
-- 3. List Tenant Own Payment History & Bill Allocations (Append-Only Read)
-- ============================================================================

create or replace function public.tenant_list_payments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.users u
     where u.id = v_uid
       and u.role = 'TENANT'
       and u.account_status = 'ACTIVE'
  ) then
    raise exception 'Active tenant account required' using errcode = '42501';
  end if;

  with my_tenants as (
    select t.id, t.landlord_id, p.name as property_name
      from public.tenants t
      join public.properties p
        on p.id = t.property_id
       and p.landlord_id = t.landlord_id
     where t.user_id = v_uid
  ),
  alloc_map as (
    select
      pa.payment_id,
      jsonb_agg(
        jsonb_build_object(
          'id', pa.id,
          'bill_id', pa.bill_id,
          'billing_period_start', b.billing_period_start,
          'billing_period_end', b.billing_period_end,
          'due_date', b.due_date,
          'amount_allocated', pa.amount_allocated
        )
        order by b.due_date asc, b.id asc
      ) as allocations_json
    from my_tenants mt
    join public.payment_allocations pa
      on pa.tenant_id = mt.id
     and pa.landlord_id = mt.landlord_id
    join public.rental_bills b
      on b.id = pa.bill_id
     and b.tenant_id = mt.id
     and b.landlord_id = mt.landlord_id
    group by pa.payment_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pay.id,
        'property_name', mt.property_name,
        'amount', pay.amount,
        'payment_date', pay.payment_date,
        'method', pay.method,
        'reference_number', pay.reference_number,
        'notes', pay.notes,
        'is_reversal', pay.is_reversal,
        'reverses_payment_id', pay.reverses_payment_id,
        'is_reversed', exists (
          select 1
            from public.payments rev
           where rev.reverses_payment_id = pay.id
             and rev.tenant_id = pay.tenant_id
             and rev.landlord_id = pay.landlord_id
        ),
        'created_at', pay.created_at,
        'allocations', coalesce(am.allocations_json, '[]'::jsonb)
      )
      order by pay.payment_date desc, pay.created_at desc, pay.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from my_tenants mt
    join public.payments pay
      on pay.tenant_id = mt.id
     and pay.landlord_id = mt.landlord_id
    left join alloc_map am on am.payment_id = pay.id;

  return v_rows;
end;
$$;

-- ============================================================================
-- 4. Update Tenant Permitted Contact Details (Phone, Address, Emergency Contact)
-- ============================================================================

create or replace function public.tenant_update_profile(
  p_phone text default null,
  p_address text default null,
  p_emergency_contact text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_emergency text := nullif(trim(coalesce(p_emergency_contact, '')), '');
  v_active_tenant_id uuid;
  v_tenant record;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.users u
     where u.id = v_uid
       and u.role = 'TENANT'
       and u.account_status = 'ACTIVE'
  ) then
    raise exception 'Active tenant account required' using errcode = '42501';
  end if;

  if v_phone is not null and length(v_phone) > 40 then
    raise exception 'Phone must be 40 characters or fewer' using errcode = '22023';
  end if;

  if v_address is not null and length(v_address) > 300 then
    raise exception 'Address must be 300 characters or fewer' using errcode = '22023';
  end if;

  if v_emergency is not null and length(v_emergency) > 200 then
    raise exception 'Emergency contact must be 200 characters or fewer' using errcode = '22023';
  end if;

  v_active_tenant_id := public.current_active_tenant_id();
  if v_active_tenant_id is null or not public.current_tenant_landlord_has_active_subscription() then
    raise exception 'Profile contact updates are unavailable while in read-only mode'
      using errcode = '42501';
  end if;

  select t.id, t.landlord_id
    into v_tenant
    from public.tenants t
   where t.id = v_active_tenant_id
     and t.user_id = v_uid
     and t.status = 'ACTIVE'
     for update;

  if not found or not public.current_tenant_landlord_has_active_subscription() then
    raise exception 'Profile contact updates are unavailable while in read-only mode'
      using errcode = '42501';
  end if;

  update public.tenants
     set phone = v_phone,
         address = v_address,
         emergency_contact = v_emergency
   where id = v_tenant.id
     and landlord_id = v_tenant.landlord_id;

  update public.users
     set phone = v_phone
   where id = v_uid;

  perform public.write_audit_log(
    v_uid,
    'TENANT',
    v_tenant.landlord_id,
    'TENANT_PROFILE_UPDATED',
    'tenants',
    v_tenant.id,
    jsonb_build_object(
      'has_phone', v_phone is not null,
      'has_address', v_address is not null,
      'has_emergency_contact', v_emergency is not null
    )
  );

  return jsonb_build_object('tenant_id', v_tenant.id);
end;
$$;

-- ============================================================================
-- 5. Hardening: Block Direct Tenant PATCH on public.users, Include Landlord
--    Account Status in Tenant Read-Only Helpers, and Scope Notifications to SENT
-- ============================================================================

drop policy if exists "self_update_users" on public.users;
create policy "self_update_users"
  on public.users for update to authenticated
  using (
    id = auth.uid()
    and account_status = 'ACTIVE'
    and role in ('SUPER_ADMIN', 'LANDLORD')
  )
  with check (
    id = auth.uid()
    and account_status = 'ACTIVE'
    and role in ('SUPER_ADMIN', 'LANDLORD')
  );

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

  if old.role = 'TENANT' then
    raise exception 'Tenant profile updates must use tenant_update_profile'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.role is distinct from old.role
     or new.account_status is distinct from old.account_status
     or new.email_verified_at is distinct from old.email_verified_at
     or new.last_login_at is distinct from old.last_login_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Restricted user fields must be updated via audited server RPCs'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.current_tenant_landlord_has_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.tenants t
      join public.users u on u.id = t.user_id
      join public.landlord_profiles lp on lp.id = t.landlord_id
      join public.users lu on lu.id = lp.user_id
      join public.subscriptions s on s.landlord_id = t.landlord_id
     where t.user_id = auth.uid()
       and t.status = 'ACTIVE'
       and u.role = 'TENANT'
       and u.account_status = 'ACTIVE'
       and lu.role = 'LANDLORD'
       and lu.account_status = 'ACTIVE'
       and (
         (s.status = 'TRIAL' and now() < s.trial_ends_at)
         or (
           s.status = 'ACTIVE'
           and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
         )
       )
  );
$$;

create or replace function public.get_my_auth_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user record;
  v_landlord jsonb := null;
  v_tenant jsonb := null;
begin
  if v_uid is null then
    return null;
  end if;

  select u.id, u.email, u.full_name, u.phone, u.role, u.account_status
    into v_user
    from public.users u
   where u.id = v_uid;

  if not found then
    return null;
  end if;

  if v_user.account_status = 'ACTIVE' and v_user.role = 'LANDLORD' then
    select jsonb_build_object(
      'id', lp.id,
      'business_name', lp.business_name,
      'timezone', lp.timezone,
      'subscription_status', s.status,
      'subscription_active', coalesce(
        (s.status = 'TRIAL' and now() < s.trial_ends_at)
        or (
          s.status = 'ACTIVE'
          and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
        ),
        false
      ),
      'trial_ends_at', s.trial_ends_at,
      'current_period_ends_at', s.current_period_ends_at
    )
      into v_landlord
      from public.landlord_profiles lp
      left join public.subscriptions s on s.landlord_id = lp.id
     where lp.user_id = v_uid;
  elsif v_user.account_status = 'ACTIVE' and v_user.role = 'TENANT' then
    select jsonb_build_object(
      'active_tenant_id', t.id,
      'has_active_landlord_subscription', coalesce(
        lu.role = 'LANDLORD'
        and lu.account_status = 'ACTIVE'
        and (
          (s.status = 'TRIAL' and now() < s.trial_ends_at)
          or (
            s.status = 'ACTIVE'
            and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
          )
        ),
        false
      )
    )
      into v_tenant
      from public.tenants t
      left join public.landlord_profiles lp on lp.id = t.landlord_id
      left join public.users lu on lu.id = lp.user_id
      left join public.subscriptions s on s.landlord_id = t.landlord_id
     where t.user_id = v_uid
       and t.status = 'ACTIVE'
     order by t.created_at desc
     limit 1;

    if v_tenant is null then
      v_tenant := jsonb_build_object(
        'active_tenant_id', null,
        'has_active_landlord_subscription', false
      );
    end if;
  end if;

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_user.id,
      'email', v_user.email,
      'full_name', v_user.full_name,
      'phone', v_user.phone,
      'role', v_user.role,
      'account_status', v_user.account_status
    ),
    'landlord', v_landlord,
    'tenant', v_tenant
  );
end;
$$;

drop policy if exists "tenant_select_own_notifications" on public.notifications;
create policy "tenant_select_own_notifications"
  on public.notifications for select to authenticated
  using (
    tenant_id in (select public.current_user_tenant_ids())
    and status = 'SENT'
  );

drop policy if exists "tenant_mark_own_notifications_read" on public.notifications;
create policy "tenant_mark_own_notifications_read"
  on public.notifications for update to authenticated
  using (
    tenant_id = (select public.current_active_tenant_id())
    and (select public.current_tenant_landlord_has_active_subscription())
    and status = 'SENT'
  )
  with check (
    tenant_id = (select public.current_active_tenant_id())
    and (select public.current_tenant_landlord_has_active_subscription())
    and status = 'SENT'
  );

revoke all on function public.guard_user_profile_update() from public, anon;
revoke all on function public.current_tenant_landlord_has_active_subscription() from public, anon;
revoke all on function public.get_my_auth_context() from public, anon;
revoke all on function public.tenant_get_portal_overview() from public, anon;
revoke all on function public.tenant_list_bills() from public, anon;
revoke all on function public.tenant_list_payments() from public, anon;
revoke all on function public.tenant_update_profile(text, text, text) from public, anon;

grant execute on function public.current_tenant_landlord_has_active_subscription() to authenticated;
grant execute on function public.get_my_auth_context() to authenticated;
grant execute on function public.tenant_get_portal_overview() to authenticated;
grant execute on function public.tenant_list_bills() to authenticated;
grant execute on function public.tenant_list_payments() to authenticated;
grant execute on function public.tenant_update_profile(text, text, text) to authenticated;
