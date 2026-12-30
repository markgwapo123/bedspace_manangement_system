-- BoardMate Phase 02: Row Level Security (RLS), Privilege Hardening & Column-Guard Triggers
-- Security invariants:
--   - ENABLE + FORCE ROW LEVEL SECURITY on all 15 tables (migrations MUST run as BYPASSRLS owner, e.g. Supabase postgres)
--   - Zero table privileges for PUBLIC and anon; TRUNCATE/TRIGGER/REFERENCES revoked from authenticated
--   - Zero-parameter SECURITY DEFINER helpers (no IDOR oracle, no RLS recursion, empty search_path, no current_user checks)
--   - Column-guard triggers are SECURITY INVOKER so current_user accurately identifies client vs server callers
--   - Payments & allocations are RPC-only (no direct client INSERT/UPDATE/DELETE)
--   - Expired landlords blocked; tenants retain historical read-only access while active-tenancy room/alert writes are gated

-- ============================================================================
-- 1. Zero-Parameter SECURITY DEFINER Identity & Subscription Helpers
-- ============================================================================

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select u.role
    from public.users u
   where u.id = auth.uid()
     and u.account_status = 'ACTIVE';
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() = 'SUPER_ADMIN', false);
$$;

create or replace function public.current_landlord_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select lp.id
    from public.landlord_profiles lp
    join public.users u on u.id = lp.user_id
   where lp.user_id = auth.uid()
     and u.role = 'LANDLORD'
     and u.account_status = 'ACTIVE';
$$;

create or replace function public.current_landlord_has_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.subscriptions s
      join public.landlord_profiles lp on lp.id = s.landlord_id
      join public.users u on u.id = lp.user_id
     where lp.user_id = auth.uid()
       and u.role = 'LANDLORD'
       and u.account_status = 'ACTIVE'
       and (
         (s.status = 'TRIAL' and now() < s.trial_ends_at)
         or (
           s.status = 'ACTIVE'
           and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
         )
       )
  );
$$;

-- All tenant record IDs owned by the active authenticated tenant (supports historical reads after move-out)
create or replace function public.current_user_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
    from public.tenants t
    join public.users u on u.id = t.user_id
   where t.user_id = auth.uid()
     and u.role = 'TENANT'
     and u.account_status = 'ACTIVE';
$$;

-- Current ACTIVE tenancy only (excludes MOVED_OUT / PENDING_INVITE)
create or replace function public.current_active_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
    from public.tenants t
    join public.users u on u.id = t.user_id
   where t.user_id = auth.uid()
     and t.status = 'ACTIVE'
     and u.role = 'TENANT'
     and u.account_status = 'ACTIVE'
   limit 1;
$$;

create or replace function public.current_active_tenant_property_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.property_id
    from public.tenants t
    join public.users u on u.id = t.user_id
   where t.user_id = auth.uid()
     and t.status = 'ACTIVE'
     and u.role = 'TENANT'
     and u.account_status = 'ACTIVE'
   limit 1;
$$;

create or replace function public.current_active_tenant_room_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.room_id
    from public.tenants t
    join public.users u on u.id = t.user_id
   where t.user_id = auth.uid()
     and t.status = 'ACTIVE'
     and u.role = 'TENANT'
     and u.account_status = 'ACTIVE'
   limit 1;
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
      join public.subscriptions s on s.landlord_id = t.landlord_id
     where t.user_id = auth.uid()
       and t.status = 'ACTIVE'
       and u.role = 'TENANT'
       and u.account_status = 'ACTIVE'
       and (
         (s.status = 'TRIAL' and now() < s.trial_ends_at)
         or (
           s.status = 'ACTIVE'
           and (s.current_period_ends_at is null or now() < s.current_period_ends_at)
         )
       )
  );
$$;

-- Server/RPC-only audit log writer (callable by postgres/SECURITY DEFINER RPCs and service_role Edge Functions)
create or replace function public.write_audit_log(
  p_actor_user_id uuid,
  p_actor_role public.user_role,
  p_landlord_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.audit_logs (
    actor_user_id,
    actor_role,
    landlord_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    p_actor_user_id,
    p_actor_role,
    p_landlord_id,
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Lock down helper function execution permissions
revoke all on function public.current_user_role() from public;
revoke all on function public.is_super_admin() from public;
revoke all on function public.current_landlord_id() from public;
revoke all on function public.current_landlord_has_active_subscription() from public;
revoke all on function public.current_user_tenant_ids() from public;
revoke all on function public.current_active_tenant_id() from public;
revoke all on function public.current_active_tenant_property_id() from public;
revoke all on function public.current_active_tenant_room_id() from public;
revoke all on function public.current_tenant_landlord_has_active_subscription() from public;
revoke all on function public.write_audit_log(uuid, public.user_role, uuid, text, text, uuid, jsonb) from public, anon, authenticated;

grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.current_landlord_id() to authenticated;
grant execute on function public.current_landlord_has_active_subscription() to authenticated;
grant execute on function public.current_user_tenant_ids() to authenticated;
grant execute on function public.current_active_tenant_id() to authenticated;
grant execute on function public.current_active_tenant_property_id() to authenticated;
grant execute on function public.current_active_tenant_room_id() to authenticated;
grant execute on function public.current_tenant_landlord_has_active_subscription() to authenticated;
grant execute on function public.write_audit_log(uuid, public.user_role, uuid, text, text, uuid, jsonb) to service_role;

-- ============================================================================
-- 2. SECURITY INVOKER Column-Level Mutation Guard Triggers
--    Using SECURITY INVOKER ensures current_user is 'authenticated' for client
--    calls and 'postgres'/'service_role' for trusted RPCs, migrations, & cron.
-- ============================================================================

-- 2.1 Prevent self privilege escalation on public.users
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

  if public.is_super_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.role is distinct from old.role
     or new.account_status is distinct from old.account_status
     or new.email_verified_at is distinct from old.email_verified_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Insufficient privileges to modify restricted user fields'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_users_guard_update
  before update on public.users
  for each row execute function public.guard_user_profile_update();

-- 2.2 Prevent landlords from forging, swapping, or unlinking tenants.user_id
create or replace function public.guard_tenants_mutation()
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

  if public.is_super_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is not null then
      raise exception 'Tenant account linkage must occur via invitation activation'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.landlord_id is distinct from old.landlord_id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Insufficient privileges to modify immutable tenant identity fields'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_tenants_guard_mutation
  before insert or update on public.tenants
  for each row execute function public.guard_tenants_mutation();

-- 2.3 Restrict landlord updates on invitations strictly to PENDING -> REVOKED
create or replace function public.guard_invitations_update()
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

  if public.is_super_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.landlord_id is distinct from old.landlord_id
     or new.tenant_id is distinct from old.tenant_id
     or new.email is distinct from old.email
     or new.token_hash is distinct from old.token_hash
     or new.expires_at is distinct from old.expires_at
     or new.accepted_at is distinct from old.accepted_at
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or old.status <> 'PENDING'
     or new.status <> 'REVOKED' then
    raise exception 'Landlords may only revoke pending invitations'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_invitations_guard_update
  before update on public.invitations
  for each row execute function public.guard_invitations_update();

-- 2.4 Prevent direct client tampering with payment accounting on rental_bills
create or replace function public.guard_rental_bills_mutation()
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

  if public.is_super_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.amount_paid <> 0 or new.status not in ('UNPAID', 'OVERDUE') then
      raise exception 'New rental bills must start unpaid with zero amount_paid'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.landlord_id is distinct from old.landlord_id
     or new.tenant_id is distinct from old.tenant_id
     or new.amount_paid is distinct from old.amount_paid
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment totals and bill identity may only be updated by billing RPCs'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('PAID', 'PARTIAL') then
      raise exception 'Bill payment status is managed automatically by payment allocations'
        using errcode = '42501';
    end if;
    if new.status = 'VOID' and old.amount_paid > 0 then
      raise exception 'Cannot void a bill with allocated payments; reverse payments first'
        using errcode = '42501';
    end if;
  end if;

  if old.amount_paid > 0 and (
     new.property_id is distinct from old.property_id
     or new.room_id is distinct from old.room_id
     or new.billing_period_start is distinct from old.billing_period_start
     or new.billing_period_end is distinct from old.billing_period_end
     or new.amount_due is distinct from old.amount_due
  ) then
    raise exception 'Cannot alter financial terms of a bill with allocated payments'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_rental_bills_guard_mutation
  before insert or update on public.rental_bills
  for each row execute function public.guard_rental_bills_mutation();

-- 2.5 Lock immutable audit metadata on expenses updates
create or replace function public.guard_expenses_update()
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

  if public.is_super_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.landlord_id is distinct from old.landlord_id
     or new.recorded_by is distinct from old.recorded_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Cannot modify immutable expense audit metadata'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trg_expenses_guard_update
  before update on public.expenses
  for each row execute function public.guard_expenses_update();

-- 2.6 Ensure tenants can ONLY update read_at on their own notifications
create or replace function public.guard_tenant_notification_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_caller_role public.user_role;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or auth.role() = 'service_role' then
    return new;
  end if;

  v_caller_role := public.current_user_role();

  if v_caller_role = 'SUPER_ADMIN' then
    return new;
  end if;

  if v_caller_role = 'TENANT' then
    if new.id is distinct from old.id
       or new.landlord_id is distinct from old.landlord_id
       or new.tenant_id is distinct from old.tenant_id
       or new.bill_id is distinct from old.bill_id
       or new.type is distinct from old.type
       or new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.idempotency_key is distinct from old.idempotency_key
       or new.scheduled_for is distinct from old.scheduled_for
       or new.sent_at is distinct from old.sent_at
       or new.status is distinct from old.status
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Tenants may only mark notifications as read'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'Insufficient privileges to update notification'
    using errcode = '42501';
end;
$$;

create trigger trg_notifications_guard_update
  before update on public.notifications
  for each row execute function public.guard_tenant_notification_update();

revoke all on function public.set_updated_at() from public, anon;
revoke all on function public.guard_user_profile_update() from public, anon;
revoke all on function public.guard_tenants_mutation() from public, anon;
revoke all on function public.guard_invitations_update() from public, anon;
revoke all on function public.guard_rental_bills_mutation() from public, anon;
revoke all on function public.guard_expenses_update() from public, anon;
revoke all on function public.guard_tenant_notification_update() from public, anon;

-- ============================================================================
-- 3. Privilege Hardening & Enable + Force RLS on All 15 Tables
-- ============================================================================

revoke all on table public.users from public, anon;
revoke all on table public.landlord_profiles from public, anon;
revoke all on table public.subscriptions from public, anon;
revoke all on table public.properties from public, anon;
revoke all on table public.rooms from public, anon;
revoke all on table public.tenants from public, anon;
revoke all on table public.invitations from public, anon;
revoke all on table public.rental_bills from public, anon;
revoke all on table public.payments from public, anon;
revoke all on table public.payment_allocations from public, anon;
revoke all on table public.expenses from public, anon;
revoke all on table public.notifications from public, anon;
revoke all on table public.announcements from public, anon;
revoke all on table public.platform_transactions from public, anon;
revoke all on table public.audit_logs from public, anon;

-- PostgreSQL RLS does not govern TRUNCATE; strip dangerous DDL/bulk privileges from authenticated
revoke truncate, trigger, references on all tables in schema public from authenticated;
revoke delete on table
  public.users,
  public.landlord_profiles,
  public.subscriptions,
  public.properties,
  public.rooms,
  public.tenants,
  public.invitations,
  public.rental_bills,
  public.payments,
  public.payment_allocations,
  public.expenses,
  public.notifications,
  public.platform_transactions,
  public.audit_logs
  from authenticated;
revoke update on table
  public.payments,
  public.payment_allocations,
  public.platform_transactions,
  public.audit_logs
  from authenticated;
revoke insert on table
  public.users,
  public.landlord_profiles,
  public.payments,
  public.payment_allocations,
  public.audit_logs
  from authenticated;

alter table public.users enable row level security;
alter table public.users force row level security;

alter table public.landlord_profiles enable row level security;
alter table public.landlord_profiles force row level security;

alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;

alter table public.properties enable row level security;
alter table public.properties force row level security;

alter table public.rooms enable row level security;
alter table public.rooms force row level security;

alter table public.tenants enable row level security;
alter table public.tenants force row level security;

alter table public.invitations enable row level security;
alter table public.invitations force row level security;

alter table public.rental_bills enable row level security;
alter table public.rental_bills force row level security;

alter table public.payments enable row level security;
alter table public.payments force row level security;

alter table public.payment_allocations enable row level security;
alter table public.payment_allocations force row level security;

alter table public.expenses enable row level security;
alter table public.expenses force row level security;

alter table public.notifications enable row level security;
alter table public.notifications force row level security;

alter table public.announcements enable row level security;
alter table public.announcements force row level security;

alter table public.platform_transactions enable row level security;
alter table public.platform_transactions force row level security;

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

-- ============================================================================
-- 4. RLS Policies by Table
-- ============================================================================

-- 4.1 public.users (no client INSERT or DELETE; self UPDATE guarded by trigger)
create policy "super_admin_select_users"
  on public.users for select to authenticated
  using ((select public.is_super_admin()));

create policy "super_admin_update_users"
  on public.users for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy "self_select_users"
  on public.users for select to authenticated
  using (id = auth.uid());

create policy "self_update_users"
  on public.users for update to authenticated
  using (id = auth.uid() and account_status = 'ACTIVE')
  with check (id = auth.uid() and account_status = 'ACTIVE');

-- 4.2 public.landlord_profiles (always readable by own landlord so expired notice works)
create policy "super_admin_select_landlord_profiles"
  on public.landlord_profiles for select to authenticated
  using ((select public.is_super_admin()));

create policy "super_admin_update_landlord_profiles"
  on public.landlord_profiles for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy "landlord_select_own_profile"
  on public.landlord_profiles for select to authenticated
  using (id = (select public.current_landlord_id()));

create policy "landlord_update_own_profile"
  on public.landlord_profiles for update to authenticated
  using (
    id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    id = (select public.current_landlord_id())
    and user_id = auth.uid()
    and (select public.current_landlord_has_active_subscription())
  );

-- 4.3 public.subscriptions (Super Admin manages; Landlord read-only own subscription)
create policy "super_admin_select_subscriptions"
  on public.subscriptions for select to authenticated
  using ((select public.is_super_admin()));

create policy "super_admin_insert_subscriptions"
  on public.subscriptions for insert to authenticated
  with check ((select public.is_super_admin()));

create policy "super_admin_update_subscriptions"
  on public.subscriptions for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy "landlord_select_own_subscription"
  on public.subscriptions for select to authenticated
  using (landlord_id = (select public.current_landlord_id()));

-- 4.4 public.properties (tenants read only while ACTIVE in that property)
create policy "super_admin_select_properties"
  on public.properties for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_properties"
  on public.properties for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_properties"
  on public.properties for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_properties"
  on public.properties for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_assigned_property"
  on public.properties for select to authenticated
  using (id = (select public.current_active_tenant_property_id()));

-- 4.5 public.rooms (tenants read only while ACTIVE in that room)
create policy "super_admin_select_rooms"
  on public.rooms for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_rooms"
  on public.rooms for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_rooms"
  on public.rooms for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_rooms"
  on public.rooms for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_assigned_room"
  on public.rooms for select to authenticated
  using (id = (select public.current_active_tenant_room_id()));

-- 4.6 public.tenants (user_id protected by trigger; tenants read all own tenancy history)
create policy "super_admin_select_tenants"
  on public.tenants for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_tenants"
  on public.tenants for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_tenants"
  on public.tenants for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_tenants"
  on public.tenants for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_own_records"
  on public.tenants for select to authenticated
  using (id in (select public.current_user_tenant_ids()));

-- 4.7 public.invitations (tenants never read token hashes directly; updates limited by trigger)
create policy "super_admin_select_invitations"
  on public.invitations for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_invitations"
  on public.invitations for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_invitations"
  on public.invitations for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and created_by = auth.uid()
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_invitations"
  on public.invitations for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

-- 4.8 public.rental_bills (no DELETE; payment accounting locked by trigger; tenants keep historical reads)
create policy "super_admin_select_rental_bills"
  on public.rental_bills for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_rental_bills"
  on public.rental_bills for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_rental_bills"
  on public.rental_bills for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_rental_bills"
  on public.rental_bills for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_own_rental_bills"
  on public.rental_bills for select to authenticated
  using (tenant_id in (select public.current_user_tenant_ids()));

-- 4.9 public.payments (RPC-only writes; read-only for clients; append-only)
create policy "super_admin_select_payments"
  on public.payments for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_payments"
  on public.payments for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_own_payments"
  on public.payments for select to authenticated
  using (tenant_id in (select public.current_user_tenant_ids()));

-- 4.10 public.payment_allocations (RPC-only writes; read-only for clients; append-only)
create policy "super_admin_select_payment_allocations"
  on public.payment_allocations for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_payment_allocations"
  on public.payment_allocations for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_own_payment_allocations"
  on public.payment_allocations for select to authenticated
  using (tenant_id in (select public.current_user_tenant_ids()));

-- 4.11 public.expenses (soft-void via is_void; no DELETE; recorded_by locked by trigger)
create policy "super_admin_select_expenses"
  on public.expenses for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_expenses"
  on public.expenses for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_expenses"
  on public.expenses for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and recorded_by = auth.uid()
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_update_expenses"
  on public.expenses for update to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  )
  with check (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

-- 4.12 public.notifications (tenants read history; mark-as-read gated to ACTIVE tenancy + active landlord sub + trigger)
create policy "super_admin_select_notifications"
  on public.notifications for select to authenticated
  using ((select public.is_super_admin()));

create policy "landlord_select_notifications"
  on public.notifications for select to authenticated
  using (
    landlord_id = (select public.current_landlord_id())
    and (select public.current_landlord_has_active_subscription())
  );

create policy "landlord_insert_manual_notifications"
  on public.notifications for insert to authenticated
  with check (
    landlord_id = (select public.current_landlord_id())
    and type = 'MANUAL_ALERT'
    and created_by = auth.uid()
    and (select public.current_landlord_has_active_subscription())
  );

create policy "tenant_select_own_notifications"
  on public.notifications for select to authenticated
  using (tenant_id in (select public.current_user_tenant_ids()));

create policy "tenant_mark_own_notifications_read"
  on public.notifications for update to authenticated
  using (
    tenant_id = (select public.current_active_tenant_id())
    and (select public.current_tenant_landlord_has_active_subscription())
  )
  with check (
    tenant_id = (select public.current_active_tenant_id())
    and (select public.current_tenant_landlord_has_active_subscription())
  );

-- 4.13 public.announcements (requires ACTIVE user role; blocks suspended/disabled/unprovisioned accounts)
create policy "super_admin_manage_announcements"
  on public.announcements for all to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy "authenticated_select_published_announcements"
  on public.announcements for select to authenticated
  using (
    (select public.current_user_role()) is not null
    and is_published = true
    and (published_at is null or published_at <= now())
    and (expires_at is null or expires_at > now())
    and (
      target_role is null
      or target_role = (select public.current_user_role())
    )
  );

-- 4.14 public.platform_transactions (append-only; Super Admin inserts/reads; Landlord reads own)
create policy "super_admin_select_platform_transactions"
  on public.platform_transactions for select to authenticated
  using ((select public.is_super_admin()));

create policy "super_admin_insert_platform_transactions"
  on public.platform_transactions for insert to authenticated
  with check (
    (select public.is_super_admin())
    and recorded_by = auth.uid()
  );

create policy "landlord_select_own_platform_transactions"
  on public.platform_transactions for select to authenticated
  using (landlord_id = (select public.current_landlord_id()));

-- 4.15 public.audit_logs (Super Admin read-only; no client INSERT/UPDATE/DELETE)
create policy "super_admin_select_audit_logs"
  on public.audit_logs for select to authenticated
  using ((select public.is_super_admin()));
