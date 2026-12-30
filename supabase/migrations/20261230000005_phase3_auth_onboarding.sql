-- BoardMate Phase 03: Authentication & Landlord Onboarding RPCs
-- Security invariants:
--   - No public tenant or super-admin registration: register_landlord_profile hardcodes role = 'LANDLORD'
--   - Calendar-month trial arithmetic (interval '1 month' in landlord timezone), never fixed 30 days
--   - Idempotent landlord registration prevents trial reset or extension
--   - All SECURITY DEFINER RPCs use SET search_path = '', never check current_user, and scope strictly to auth.uid()

-- ============================================================================
-- 1. Single-Roundtrip Auth Context Loader (strictly scoped to auth.uid())
-- ============================================================================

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
        (s.status = 'TRIAL' and now() < s.trial_ends_at)
        or (
          s.status = 'ACTIVE'
          and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
        ),
        false
      )
    )
      into v_tenant
      from public.tenants t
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

-- ============================================================================
-- 2. Atomic Landlord Registration & One-Calendar-Month Trial Provisioning
-- ============================================================================

create or replace function public.register_landlord_profile(
  p_full_name text,
  p_business_name text,
  p_phone text default null,
  p_timezone text default 'Asia/Manila'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_existing_role public.user_role;
  v_existing_status public.account_status;
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_business_name text := trim(coalesce(p_business_name, ''));
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_tz text := trim(coalesce(p_timezone, ''));
  v_landlord_id uuid;
  v_now timestamptz := now();
  v_trial_ends timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if length(v_full_name) = 0 or length(v_full_name) > 120 then
    raise exception 'Full name is required and must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_business_name) = 0 or length(v_business_name) > 150 then
    raise exception 'Business name is required and must be 150 characters or fewer'
      using errcode = '22023';
  end if;

  if v_phone is not null and length(v_phone) > 40 then
    raise exception 'Phone number must be 40 characters or fewer'
      using errcode = '22023';
  end if;

  if v_tz = '' or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    v_tz := 'Asia/Manila';
  end if;

  -- Serialize concurrent provisioning attempts for the same auth user
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 0));

  select lower(au.email), au.email_confirmed_at
    into v_email, v_email_confirmed_at
    from auth.users au
   where au.id = v_uid;

  if v_email is null or length(trim(v_email)) = 0 then
    raise exception 'Authenticated account email is missing' using errcode = '42501';
  end if;

  select u.role, u.account_status
    into v_existing_role, v_existing_status
    from public.users u
   where u.id = v_uid
     for update;

  if found then
    if v_existing_role <> 'LANDLORD' then
      raise exception 'Account is already registered with a different role'
        using errcode = '42501';
    end if;

    if v_existing_status <> 'ACTIVE' then
      raise exception 'Account is not active' using errcode = '42501';
    end if;

    -- Idempotent: if already provisioned, return current context without resetting trial
    if exists (select 1 from public.landlord_profiles where user_id = v_uid) then
      return public.get_my_auth_context();
    end if;
  else
    insert into public.users (
      id,
      email,
      full_name,
      phone,
      role,
      account_status,
      email_verified_at,
      last_login_at
    )
    values (
      v_uid,
      v_email,
      v_full_name,
      v_phone,
      'LANDLORD',
      'ACTIVE',
      v_email_confirmed_at,
      v_now
    );
  end if;

  insert into public.landlord_profiles (
    user_id,
    business_name,
    contact_email,
    contact_phone,
    timezone
  )
  values (
    v_uid,
    v_business_name,
    v_email,
    v_phone,
    v_tz
  )
  returning id into v_landlord_id;

  -- Exact 1-calendar-month trial in the landlord's timezone (not fixed 30 days)
  v_trial_ends := ((v_now at time zone v_tz) + interval '1 month') at time zone v_tz;

  insert into public.subscriptions (
    landlord_id,
    plan_name,
    status,
    trial_starts_at,
    trial_ends_at
  )
  values (
    v_landlord_id,
    'TRIAL',
    'TRIAL',
    v_now,
    v_trial_ends
  );

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'LANDLORD_REGISTERED',
    'landlord_profiles',
    v_landlord_id,
    jsonb_build_object(
      'timezone', v_tz,
      'trial_starts_at', v_now,
      'trial_ends_at', v_trial_ends
    )
  );

  return public.get_my_auth_context();
end;
$$;

-- ============================================================================
-- 3. Last-Login Timestamp Updater (strictly scoped to auth.uid())
-- ============================================================================

create or replace function public.touch_last_login()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.users
     set last_login_at = now()
   where id = auth.uid()
     and account_status = 'ACTIVE';
$$;

revoke all on function public.get_my_auth_context() from public, anon;
revoke all on function public.register_landlord_profile(text, text, text, text) from public, anon;
revoke all on function public.touch_last_login() from public, anon;

grant execute on function public.get_my_auth_context() to authenticated;
grant execute on function public.register_landlord_profile(text, text, text, text) to authenticated;
grant execute on function public.touch_last_login() to authenticated;
