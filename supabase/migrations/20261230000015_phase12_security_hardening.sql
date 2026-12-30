-- BoardMate Phase 12: Final Security Hardening, Audited Announcements RPCs,
-- Lock-Order Fix, Subscription Expiry Schedule & Dashboard Timezone Alignment
--
-- Security invariants:
--   - Revokes remaining unused direct PostgREST policies and table grants on
--     subscriptions, platform_transactions, landlord_profiles, invitations,
--     announcements, and super-admin direct users updates so every sensitive
--     mutation flows exclusively through validated, audited SECURITY DEFINER RPCs
--   - Routes Super Admin announcement mutations through audited SECURITY DEFINER RPCs
--     (admin_create_announcement, admin_set_announcement_active, admin_delete_announcement)
--     deriving created_by strictly from auth.uid()
--   - Removes retry loop inside accept_tenant_invitation() to guarantee strict top-down
--     lock ordering (properties -> rooms -> tenants -> invitations) with zero deadlock risk
--   - Schedules expire_overdue_subscriptions() hourly via permission-safe pg_cron block
--   - Enforces length bounds on public.users self-updates and requires active subscription
--     for landlord direct profile updates
--   - Evaluates landlord_get_dashboard_summary() overdue bills per property timezone

-- ============================================================================
-- 1. Drop Unused Direct PostgREST Policies & Revoke Table Grants
-- ============================================================================

drop policy if exists "super_admin_insert_subscriptions" on public.subscriptions;
drop policy if exists "super_admin_update_subscriptions" on public.subscriptions;
drop policy if exists "super_admin_insert_platform_transactions" on public.platform_transactions;
drop policy if exists "super_admin_update_landlord_profiles" on public.landlord_profiles;
drop policy if exists "super_admin_update_users" on public.users;
drop policy if exists "landlord_select_invitations" on public.invitations;
drop policy if exists "super_admin_select_invitations" on public.invitations;
drop policy if exists "super_admin_manage_announcements" on public.announcements;
drop policy if exists "super_admin_select_announcements" on public.announcements;
create policy "super_admin_select_announcements"
  on public.announcements for select to authenticated
  using ((select public.is_super_admin()));

revoke insert, update on public.subscriptions from authenticated;
revoke insert on public.platform_transactions from authenticated;
revoke update on public.landlord_profiles from authenticated;
revoke select on public.invitations from authenticated;
revoke insert, update, delete on public.announcements from authenticated;

-- ============================================================================
-- 2. Audited Super Admin Announcement RPCs
-- ============================================================================

create or replace function public.admin_create_announcement(
  p_title text,
  p_body text,
  p_target_role public.user_role default null,
  p_is_published boolean default true,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_is_published boolean := coalesce(p_is_published, true);
  v_now timestamptz := now();
  v_row public.announcements%rowtype;
begin
  if v_uid is null or not public.is_super_admin() then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  if length(v_title) = 0 or length(v_title) > 160 then
    raise exception 'Announcement title is required and must be 160 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_body) = 0 or length(v_body) > 4000 then
    raise exception 'Announcement body is required and must be 4000 characters or fewer'
      using errcode = '22023';
  end if;

  if p_expires_at is not null and p_expires_at <= v_now then
    raise exception 'Announcement expiry must be in the future'
      using errcode = '22023';
  end if;

  insert into public.announcements (
    title,
    body,
    target_role,
    is_published,
    published_at,
    expires_at,
    created_by
  )
  values (
    v_title,
    v_body,
    p_target_role,
    v_is_published,
    case when v_is_published then v_now else null end,
    p_expires_at,
    v_uid
  )
  returning * into v_row;

  perform public.write_audit_log(
    v_uid,
    'SUPER_ADMIN',
    null,
    'ANNOUNCEMENT_CREATED',
    'announcements',
    v_row.id,
    jsonb_build_object(
      'target_role', v_row.target_role,
      'is_published', v_row.is_published,
      'expires_at', v_row.expires_at
    )
  );

  return jsonb_build_object(
    'id', v_row.id,
    'title', v_row.title,
    'body', v_row.body,
    'target_role', v_row.target_role,
    'is_published', v_row.is_published,
    'published_at', v_row.published_at,
    'expires_at', v_row.expires_at,
    'created_by', v_row.created_by,
    'created_at', v_row.created_at
  );
end;
$$;

create or replace function public.admin_set_announcement_active(
  p_announcement_id uuid,
  p_is_published boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_published boolean := coalesce(p_is_published, false);
  v_now timestamptz := now();
  v_row public.announcements%rowtype;
begin
  if v_uid is null or not public.is_super_admin() then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  if p_announcement_id is null then
    raise exception 'Announcement not found' using errcode = '22023';
  end if;

  update public.announcements
     set is_published = v_is_published,
         published_at = case
           when v_is_published then coalesce(published_at, v_now)
           else null
         end
   where id = p_announcement_id
   returning * into v_row;

  if not found then
    raise exception 'Announcement not found' using errcode = '22023';
  end if;

  perform public.write_audit_log(
    v_uid,
    'SUPER_ADMIN',
    null,
    'ANNOUNCEMENT_STATUS_UPDATED',
    'announcements',
    v_row.id,
    jsonb_build_object('is_published', v_row.is_published)
  );

  return jsonb_build_object(
    'id', v_row.id,
    'is_published', v_row.is_published,
    'published_at', v_row.published_at
  );
end;
$$;

create or replace function public.admin_delete_announcement(
  p_announcement_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.announcements%rowtype;
begin
  if v_uid is null or not public.is_super_admin() then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  if p_announcement_id is null then
    raise exception 'Announcement not found' using errcode = '22023';
  end if;

  delete from public.announcements
   where id = p_announcement_id
   returning * into v_row;

  if not found then
    raise exception 'Announcement not found' using errcode = '22023';
  end if;

  perform public.write_audit_log(
    v_uid,
    'SUPER_ADMIN',
    null,
    'ANNOUNCEMENT_DELETED',
    'announcements',
    v_row.id,
    jsonb_build_object('title', v_row.title)
  );

  return jsonb_build_object('id', v_row.id, 'deleted', true);
end;
$$;

revoke all on function public.admin_create_announcement(text, text, public.user_role, boolean, timestamptz) from public, anon;
grant execute on function public.admin_create_announcement(text, text, public.user_role, boolean, timestamptz) to authenticated;

revoke all on function public.admin_set_announcement_active(uuid, boolean) from public, anon;
grant execute on function public.admin_set_announcement_active(uuid, boolean) to authenticated;

revoke all on function public.admin_delete_announcement(uuid) from public, anon;
grant execute on function public.admin_delete_announcement(uuid) to authenticated;

-- ============================================================================
-- 3. Fix Lock-Order Retry Bug in accept_tenant_invitation()
--    Fail fast with SQLSTATE 40001 instead of re-acquiring room locks while
--    already holding the tenant row lock in the same transaction.
-- ============================================================================

create or replace function public.accept_tenant_invitation(
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
  v_hash text;
  v_auth_email text;
  v_email_confirmed_at timestamptz;
  v_lookup record;
  v_inv record;
  v_tenant record;
  v_prop_active boolean;
  v_room record;
  v_active_in_room integer;
  v_landlord_active boolean;
  v_existing_role public.user_role;
  v_existing_status public.account_status;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if length(v_token) < 32 or length(v_token) > 256 then
    raise exception 'Invalid or expired invitation token' using errcode = '22023';
  end if;

  select lower(au.email), au.email_confirmed_at
    into v_auth_email, v_email_confirmed_at
    from auth.users au
   where au.id = v_uid;

  if v_auth_email is null or length(trim(v_auth_email)) = 0 then
    raise exception 'Authenticated email is missing' using errcode = '42501';
  end if;

  if v_email_confirmed_at is null then
    raise exception 'Email address must be verified before accepting this invitation'
      using errcode = '42501';
  end if;

  v_hash := encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex');

  -- Single-pass top-down locking: properties FOR SHARE -> rooms FOR UPDATE -> tenants FOR UPDATE -> invitations FOR UPDATE
  select
    i.id as invitation_id,
    i.tenant_id,
    i.landlord_id,
    t.property_id,
    t.room_id
    into v_lookup
    from public.invitations i
    join public.tenants t
      on t.id = i.tenant_id
     and t.landlord_id = i.landlord_id
   where i.token_hash = v_hash
     and i.status = 'PENDING'
     and i.expires_at > v_now;

  if not found then
    raise exception 'Invalid or expired invitation token' using errcode = '22023';
  end if;

  select p.is_active
    into v_prop_active
    from public.properties p
   where p.id = v_lookup.property_id
     and p.landlord_id = v_lookup.landlord_id
     for share;

  if v_lookup.room_id is not null then
    select r.id, r.capacity, r.is_active, r.is_under_maintenance
      into v_room
      from public.rooms r
     where r.id = v_lookup.room_id
       and r.property_id = v_lookup.property_id
       and r.landlord_id = v_lookup.landlord_id
       for update;
  else
    v_room := null;
  end if;

  select *
    into v_tenant
    from public.tenants t
   where t.id = v_lookup.tenant_id
     and t.landlord_id = v_lookup.landlord_id
     for update;

  if not found then
    raise exception 'Invitation is no longer valid for this tenant record' using errcode = '22023';
  end if;

  if v_tenant.property_id is distinct from v_lookup.property_id
     or v_tenant.room_id is distinct from v_lookup.room_id then
    raise exception 'Invitation state changed. Please try again' using errcode = '40001';
  end if;

  select *
    into v_inv
    from public.invitations i
   where i.id = v_lookup.invitation_id
     and i.landlord_id = v_lookup.landlord_id
     for update;

  if not found or v_inv.status <> 'PENDING' or v_inv.expires_at <= v_now then
    raise exception 'Invalid or expired invitation token' using errcode = '22023';
  end if;

  if v_auth_email <> lower(v_inv.email) then
    raise exception 'Signed-in email does not match this invitation' using errcode = '42501';
  end if;

  select exists (
    select 1
      from public.landlord_profiles lp
      join public.users lu on lu.id = lp.user_id
      join public.subscriptions s on s.landlord_id = lp.id
     where lp.id = v_inv.landlord_id
       and lu.role = 'LANDLORD'
       and lu.account_status = 'ACTIVE'
       and (
         (s.status = 'TRIAL' and v_now < s.trial_ends_at)
         or (s.status = 'ACTIVE' and (s.current_period_ends_at is null or v_now < s.current_period_ends_at))
       )
  ) into v_landlord_active;

  if not v_landlord_active then
    raise exception 'Landlord subscription is currently inactive' using errcode = '42501';
  end if;

  if v_tenant.status <> 'PENDING_INVITE' or v_tenant.user_id is not null or v_tenant.room_id is null then
    raise exception 'Invitation is no longer valid for this tenant record' using errcode = '22023';
  end if;

  if not coalesce(v_prop_active, false) or v_room.id is null or not v_room.is_active or v_room.is_under_maintenance then
    raise exception 'Assigned room is currently unavailable' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_active_in_room
    from public.tenants t
   where t.room_id = v_tenant.room_id
     and t.landlord_id = v_tenant.landlord_id
     and t.status = 'ACTIVE';

  if v_active_in_room >= v_room.capacity then
    raise exception 'Assigned room is at full capacity' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 0));

  select u.role, u.account_status
    into v_existing_role, v_existing_status
    from public.users u
   where u.id = v_uid
     for update;

  if found then
    if v_existing_role <> 'TENANT' then
      raise exception 'This account already belongs to a non-tenant role' using errcode = '42501';
    end if;
    if v_existing_status <> 'ACTIVE' then
      raise exception 'Account is not active' using errcode = '42501';
    end if;
    if exists (
      select 1
        from public.tenants t
       where t.user_id = v_uid
         and t.status <> 'MOVED_OUT'
    ) then
      raise exception 'Account already has an active tenancy' using errcode = '22023';
    end if;

    update public.users
       set last_login_at = v_now,
           email_verified_at = coalesce(email_verified_at, v_email_confirmed_at)
     where id = v_uid;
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
      v_auth_email,
      v_tenant.full_name,
      v_tenant.phone,
      'TENANT',
      'ACTIVE',
      v_email_confirmed_at,
      v_now
    );
  end if;

  update public.tenants
     set user_id = v_uid,
         status = 'ACTIVE'
   where id = v_tenant.id
     and landlord_id = v_tenant.landlord_id;

  update public.invitations
     set status = 'ACCEPTED',
         accepted_at = v_now
   where id = v_inv.id;

  perform public.write_audit_log(
    v_uid,
    'TENANT',
    v_tenant.landlord_id,
    'TENANT_INVITATION_ACCEPTED',
    'tenants',
    v_tenant.id,
    jsonb_build_object('invitation_id', v_inv.id, 'room_id', v_tenant.room_id)
  );

  return public.get_my_auth_context();
end;
$$;

revoke all on function public.accept_tenant_invitation(text) from public, anon;
grant execute on function public.accept_tenant_invitation(text) to authenticated;

-- ============================================================================
-- 4. Bound public.users Self-Updates & Require Active Subscription for Landlords
-- ============================================================================

drop policy if exists "self_update_users" on public.users;
create policy "self_update_users"
  on public.users for update to authenticated
  using (
    id = auth.uid()
    and account_status = 'ACTIVE'
    and (
      role = 'SUPER_ADMIN'
      or (role = 'LANDLORD' and public.current_landlord_has_active_subscription())
    )
  )
  with check (
    id = auth.uid()
    and account_status = 'ACTIVE'
    and (
      role = 'SUPER_ADMIN'
      or (role = 'LANDLORD' and public.current_landlord_has_active_subscription())
    )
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

  if length(trim(coalesce(new.full_name, ''))) = 0
     or length(trim(coalesce(new.full_name, ''))) > 120 then
    raise exception 'Full name is required and must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if new.phone is not null and length(new.phone) > 40 then
    raise exception 'Contact number must be 40 characters or fewer'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 5. Align Landlord Dashboard Overdue Count to Property Timezone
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

  with bill_eval as (
    select
      b.balance,
      b.amount_paid,
      b.due_date,
      (
        now() at time zone coalesce(
          (select tzn.name from pg_catalog.pg_timezone_names tzn where tzn.name = p.timezone),
          v_tz
        )
      )::date as prop_today
    from public.rental_bills b
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = v_landlord_id
   where b.landlord_id = v_landlord_id
     and b.status <> 'VOID'
  )
  select
    count(*) filter (where balance = 0),
    count(*) filter (where balance > 0 and due_date >= prop_today and amount_paid > 0),
    count(*) filter (where balance > 0 and due_date >= prop_today and amount_paid = 0),
    count(*) filter (where balance > 0 and due_date < prop_today),
    coalesce(sum(balance), 0)
    into v_paid_bills, v_partial_bills, v_unpaid_bills, v_overdue_bills, v_outstanding_balance
    from bill_eval;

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

revoke all on function public.landlord_get_dashboard_summary() from public, anon;
grant execute on function public.landlord_get_dashboard_summary() to authenticated;

-- ============================================================================
-- 6. Permission-Safe Hourly pg_cron Schedule for Subscription Expiration
-- ============================================================================

do $$
begin
  if exists (
    select 1
      from pg_catalog.pg_extension
     where extname = 'pg_cron'
  ) then
    begin
      if exists (
        select 1
          from cron.job
         where jobname = 'boardmate-expire-subscriptions-hourly'
      ) then
        perform cron.unschedule('boardmate-expire-subscriptions-hourly');
      end if;

      perform cron.schedule(
        'boardmate-expire-subscriptions-hourly',
        '15 * * * *',
        'select public.expire_overdue_subscriptions();'
      );
    exception
      when insufficient_privilege or undefined_table or undefined_function then
        null;
    end;
  end if;
end;
$$;
