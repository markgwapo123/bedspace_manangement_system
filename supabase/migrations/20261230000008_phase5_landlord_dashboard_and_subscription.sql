-- BoardMate Phase 05: Landlord Dashboard KPIs, Validated Profile Update & Subscription Expiration Job
-- Security invariants:
--   - Drops direct landlord_update_own_profile RLS policy so updates MUST pass through audited landlord_update_profile()
--   - Landlord RPCs never accept a client-supplied landlord_id (always derived from public.current_landlord_id())
--   - Landlord RPCs enforce public.current_landlord_has_active_subscription()
--   - All SECURITY DEFINER RPCs use SET search_path = '' and NEVER inspect current_user
--   - Validates IANA timezone (pg_timezone_names) & contact email format server-side
--   - expire_overdue_subscriptions() uses deterministic FOR UPDATE SKIP LOCKED and is granted to service_role only

-- Force landlord profile edits through validated, audited RPC
drop policy if exists "landlord_update_own_profile" on public.landlord_profiles;

-- ============================================================================
-- 1. Landlord Dashboard Aggregated KPIs (Derived Occupancy & Live Overdue)
-- ============================================================================

create or replace function public.landlord_get_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_landlord_id uuid := public.current_landlord_id();
  v_tz text;
  v_today date;
  v_month_start date;
  v_month_end date;
  v_total_properties bigint;
  v_total_rooms bigint;
  v_occupied_rooms bigint;
  v_available_rooms bigint;
  v_full_rooms bigint;
  v_maintenance_rooms bigint;
  v_active_tenants bigint;
  v_paid_bills bigint;
  v_partial_bills bigint;
  v_unpaid_bills bigint;
  v_overdue_bills bigint;
  v_total_collected numeric;
  v_outstanding_balance numeric;
begin
  if v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  select lp.timezone
    into v_tz
    from public.landlord_profiles lp
   where lp.id = v_landlord_id;

  if v_tz is null or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    v_tz := 'Asia/Manila';
  end if;

  v_today := (now() at time zone v_tz)::date;
  v_month_start := date_trunc('month', v_today::timestamp)::date;
  v_month_end := (v_month_start + interval '1 month')::date;

  select count(*)
    into v_total_properties
    from public.properties p
   where p.landlord_id = v_landlord_id
     and p.is_active = true;

  with room_occ as (
    select
      r.id,
      r.capacity,
      r.is_under_maintenance,
      count(t.id) as active_count
    from public.rooms r
    join public.properties p
      on p.id = r.property_id
     and p.landlord_id = v_landlord_id
     and p.is_active = true
    left join public.tenants t
      on t.room_id = r.id
     and t.landlord_id = v_landlord_id
     and t.status = 'ACTIVE'
    where r.landlord_id = v_landlord_id
      and r.is_active = true
    group by r.id, r.capacity, r.is_under_maintenance
  )
  select
    count(*),
    count(*) filter (where not is_under_maintenance and active_count > 0),
    count(*) filter (where not is_under_maintenance and active_count = 0),
    count(*) filter (where not is_under_maintenance and active_count >= capacity),
    count(*) filter (where is_under_maintenance)
    into v_total_rooms, v_occupied_rooms, v_available_rooms, v_full_rooms, v_maintenance_rooms
    from room_occ;

  select count(*)
    into v_active_tenants
    from public.tenants t
   where t.landlord_id = v_landlord_id
     and t.status = 'ACTIVE';

  select
    count(*) filter (where b.balance = 0),
    count(*) filter (where b.balance > 0 and b.due_date >= v_today and b.amount_paid > 0),
    count(*) filter (where b.balance > 0 and b.due_date >= v_today and b.amount_paid = 0),
    count(*) filter (where b.balance > 0 and b.due_date < v_today),
    coalesce(sum(b.balance), 0)
    into v_paid_bills, v_partial_bills, v_unpaid_bills, v_overdue_bills, v_outstanding_balance
    from public.rental_bills b
   where b.landlord_id = v_landlord_id
     and b.status <> 'VOID';

  select coalesce(sum(p.amount), 0)
    into v_total_collected
    from public.payments p
   where p.landlord_id = v_landlord_id
     and p.payment_date >= v_month_start
     and p.payment_date < v_month_end;

  return jsonb_build_object(
    'total_properties', v_total_properties,
    'total_rooms', v_total_rooms,
    'occupied_rooms', v_occupied_rooms,
    'available_rooms', v_available_rooms,
    'full_rooms', v_full_rooms,
    'maintenance_rooms', v_maintenance_rooms,
    'active_tenants', v_active_tenants,
    'paid_bills', v_paid_bills,
    'partial_bills', v_partial_bills,
    'unpaid_bills', v_unpaid_bills,
    'overdue_bills', v_overdue_bills,
    'total_rent_collected', v_total_collected,
    'outstanding_balance', v_outstanding_balance
  );
end;
$$;

-- ============================================================================
-- 2. Validated Landlord Business Profile Update (with Timezone & Email Checks)
-- ============================================================================

create or replace function public.landlord_update_profile(
  p_business_name text,
  p_contact_email text default null,
  p_contact_phone text default null,
  p_address text default null,
  p_timezone text default 'Asia/Manila'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_business_name text := trim(coalesce(p_business_name, ''));
  v_contact_email text := nullif(trim(coalesce(p_contact_email, '')), '');
  v_contact_phone text := nullif(trim(coalesce(p_contact_phone, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_tz text := trim(coalesce(p_timezone, ''));
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if length(v_business_name) = 0 or length(v_business_name) > 150 then
    raise exception 'Business name is required and must be 150 characters or fewer'
      using errcode = '22023';
  end if;

  if v_contact_email is not null and (
    length(v_contact_email) > 254
    or v_contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Invalid contact email address' using errcode = '22023';
  end if;

  if v_contact_phone is not null and length(v_contact_phone) > 40 then
    raise exception 'Contact phone must be 40 characters or fewer' using errcode = '22023';
  end if;

  if v_address is not null and length(v_address) > 300 then
    raise exception 'Address must be 300 characters or fewer' using errcode = '22023';
  end if;

  if v_tz = '' or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    raise exception 'Invalid IANA timezone' using errcode = '22023';
  end if;

  update public.landlord_profiles
     set business_name = v_business_name,
         contact_email = v_contact_email,
         contact_phone = v_contact_phone,
         address = v_address,
         timezone = v_tz
   where id = v_landlord_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'LANDLORD_PROFILE_UPDATED',
    'landlord_profiles',
    v_landlord_id,
    jsonb_build_object('timezone', v_tz)
  );

  return jsonb_build_object(
    'id', v_landlord_id,
    'business_name', v_business_name,
    'contact_email', v_contact_email,
    'contact_phone', v_contact_phone,
    'address', v_address,
    'timezone', v_tz
  );
end;
$$;

-- ============================================================================
-- 3. Scheduled Job RPC: Mark Overdue Trials/Subscriptions as EXPIRED
--    Deterministic locking prevents deadlocks with concurrent admin updates.
-- ============================================================================

create or replace function public.expire_overdue_subscriptions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_rec record;
  v_count integer := 0;
begin
  for v_rec in
    with targets as (
      select s.id
        from public.subscriptions s
       where (s.status = 'TRIAL' and v_now >= s.trial_ends_at)
          or (s.status = 'ACTIVE' and s.current_period_ends_at is not null and v_now >= s.current_period_ends_at)
       order by s.id
       for update skip locked
    )
    update public.subscriptions s
       set status = 'EXPIRED',
           expired_at = v_now
      from targets t
     where s.id = t.id
       and (
         (s.status = 'TRIAL' and v_now >= s.trial_ends_at)
         or (s.status = 'ACTIVE' and s.current_period_ends_at is not null and v_now >= s.current_period_ends_at)
       )
    returning s.id, s.landlord_id, s.plan_name
  loop
    v_count := v_count + 1;
    perform public.write_audit_log(
      null,
      null,
      v_rec.landlord_id,
      'SUBSCRIPTION_EXPIRED',
      'subscriptions',
      v_rec.id,
      jsonb_build_object('plan_name', v_rec.plan_name, 'expired_at', v_now)
    );
  end loop;

  return v_count;
end;
$$;

revoke all on function public.landlord_get_dashboard_summary() from public, anon;
revoke all on function public.landlord_update_profile(text, text, text, text, text) from public, anon;
revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;

grant execute on function public.landlord_get_dashboard_summary() to authenticated;
grant execute on function public.landlord_update_profile(text, text, text, text, text) to authenticated;
grant execute on function public.expire_overdue_subscriptions() to service_role;
