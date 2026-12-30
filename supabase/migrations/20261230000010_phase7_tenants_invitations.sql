-- BoardMate Phase 07: Tenant Management & Secure One-Time Invitations RPCs
-- Security invariants:
--   - Drops direct landlord INSERT/UPDATE policies and revokes INSERT, UPDATE grants on tenants & invitations
--   - Landlord never sees or sets a tenant's password; tenant sets own password on /activate
--   - 256-bit random tokens (extensions.gen_random_bytes(32)) stored ONLY as SHA-256 hex digests
--   - accept_tenant_invitation enforces strict email match (auth.users.email = invitations.email) and TENANT role
--   - Room capacity & maintenance invariants enforced under FOR SHARE / FOR UPDATE locks
--   - All SECURITY DEFINER RPCs use SET search_path = '' and NEVER inspect current_user

drop policy if exists "landlord_insert_tenants" on public.tenants;
drop policy if exists "landlord_update_tenants" on public.tenants;
drop policy if exists "landlord_insert_invitations" on public.invitations;
drop policy if exists "landlord_update_invitations" on public.invitations;

revoke insert, update on table public.tenants, public.invitations from authenticated;

-- ============================================================================
-- 1. List Landlord Tenants (Never Exposes invitations.token_hash)
-- ============================================================================

create or replace function public.landlord_list_tenants(
  p_property_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_landlord_id uuid := public.current_landlord_id();
  v_rows jsonb;
begin
  if v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  with tenant_balances as (
    select
      b.tenant_id,
      coalesce(sum(b.balance), 0) as outstanding_balance
    from public.rental_bills b
    where b.landlord_id = v_landlord_id
      and b.status <> 'VOID'
    group by b.tenant_id
  ),
  latest_inv as (
    select distinct on (i.tenant_id)
      i.tenant_id,
      i.id as invitation_id,
      case
        when i.status = 'PENDING' and now() >= i.expires_at then 'EXPIRED'::public.invitation_status
        else i.status
      end as effective_status,
      i.expires_at
    from public.invitations i
    where i.landlord_id = v_landlord_id
    order by i.tenant_id, i.created_at desc, i.id desc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'property_id', t.property_id,
        'property_name', p.name,
        'room_id', t.room_id,
        'room_number', r.room_number,
        'room_type', r.room_type,
        'full_name', t.full_name,
        'email', t.email,
        'phone', t.phone,
        'address', t.address,
        'emergency_contact', t.emergency_contact,
        'status', t.status,
        'move_in_date', t.move_in_date,
        'move_out_date', t.move_out_date,
        'rent_due_day', t.rent_due_day,
        'monthly_rent', t.monthly_rent,
        'security_deposit', t.security_deposit,
        'outstanding_balance', coalesce(tb.outstanding_balance, 0),
        'latest_invitation_id', li.invitation_id,
        'latest_invitation_status', li.effective_status,
        'latest_invitation_expires_at', li.expires_at
      )
      order by
        case t.status
          when 'ACTIVE' then 1
          when 'PENDING_INVITE' then 2
          else 3
        end,
        t.created_at desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.tenants t
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = v_landlord_id
    left join public.rooms r
      on r.id = t.room_id
     and r.landlord_id = v_landlord_id
    left join tenant_balances tb on tb.tenant_id = t.id
    left join latest_inv li on li.tenant_id = t.id
   where t.landlord_id = v_landlord_id
     and (p_property_id is null or t.property_id = p_property_id);

  return v_rows;
end;
$$;

-- ============================================================================
-- 2. Create Tenant & Generate One-Time 72h Hashed Activation Invitation
-- ============================================================================

create or replace function public.landlord_create_tenant_with_invite(
  p_property_id uuid,
  p_room_id uuid,
  p_full_name text,
  p_email text,
  p_move_in_date date,
  p_monthly_rent numeric,
  p_security_deposit numeric default 0,
  p_rent_due_day smallint default null,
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
  v_landlord_id uuid := public.current_landlord_id();
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_emergency text := nullif(trim(coalesce(p_emergency_contact, '')), '');
  v_prop_active boolean;
  v_room record;
  v_reserved_count integer;
  v_tenant_id uuid;
  v_inv_id uuid;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz := now() + interval '72 hours';
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_property_id is null or p_room_id is null or p_move_in_date is null then
    raise exception 'Property, room, and move-in date are required' using errcode = '22023';
  end if;

  if length(v_full_name) = 0 or length(v_full_name) > 120 then
    raise exception 'Tenant full name is required and must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_email) = 0 or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Valid tenant email address is required' using errcode = '22023';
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

  if p_rent_due_day is not null and (p_rent_due_day < 1 or p_rent_due_day > 31) then
    raise exception 'Rent due day must be between 1 and 31' using errcode = '22023';
  end if;

  if p_monthly_rent is null
     or not (p_monthly_rent between 0 and 9999999999.99)
     or round(p_monthly_rent, 2) <> p_monthly_rent then
    raise exception 'Monthly rent must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if p_security_deposit is null
     or not (p_security_deposit between 0 and 9999999999.99)
     or round(p_security_deposit, 2) <> p_security_deposit then
    raise exception 'Security deposit must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  -- Top-down locks: property FOR SHARE -> room FOR UPDATE
  select p.is_active
    into v_prop_active
    from public.properties p
   where p.id = p_property_id
     and p.landlord_id = v_landlord_id
     for share;

  if not found or not v_prop_active then
    raise exception 'Selected property is not available' using errcode = '22023';
  end if;

  select r.id, r.capacity, r.is_active, r.is_under_maintenance
    into v_room
    from public.rooms r
   where r.id = p_room_id
     and r.property_id = p_property_id
     and r.landlord_id = v_landlord_id
     for update;

  if not found or not v_room.is_active or v_room.is_under_maintenance then
    raise exception 'Selected room is unavailable or under maintenance' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_reserved_count
    from public.tenants t
   where t.room_id = p_room_id
     and t.landlord_id = v_landlord_id
     and t.status in ('ACTIVE', 'PENDING_INVITE');

  if v_reserved_count >= v_room.capacity then
    raise exception 'Room is at full capacity' using errcode = '22023';
  end if;

  insert into public.tenants (
    landlord_id,
    user_id,
    property_id,
    room_id,
    full_name,
    email,
    phone,
    address,
    emergency_contact,
    status,
    move_in_date,
    rent_due_day,
    monthly_rent,
    security_deposit
  )
  values (
    v_landlord_id,
    null,
    p_property_id,
    p_room_id,
    v_full_name,
    v_email,
    v_phone,
    v_address,
    v_emergency,
    'PENDING_INVITE',
    p_move_in_date,
    p_rent_due_day,
    p_monthly_rent,
    p_security_deposit
  )
  returning id into v_tenant_id;

  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(convert_to(v_raw_token, 'UTF8'), 'sha256'), 'hex');

  insert into public.invitations (
    landlord_id,
    tenant_id,
    email,
    token_hash,
    status,
    expires_at,
    created_by
  )
  values (
    v_landlord_id,
    v_tenant_id,
    v_email,
    v_token_hash,
    'PENDING',
    v_expires_at,
    v_uid
  )
  returning id into v_inv_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'TENANT_CREATED',
    'tenants',
    v_tenant_id,
    jsonb_build_object(
      'property_id', p_property_id,
      'room_id', p_room_id,
      'monthly_rent', p_monthly_rent
    )
  );

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'INVITATION_CREATED',
    'invitations',
    v_inv_id,
    jsonb_build_object('tenant_id', v_tenant_id, 'expires_at', v_expires_at)
  );

  return jsonb_build_object(
    'tenant_id', v_tenant_id,
    'invitation_id', v_inv_id,
    'activation_token', v_raw_token,
    'expires_at', v_expires_at
  );
end;
$$;

-- ============================================================================
-- 3. Update Tenant Profile / Room Reassignment (Non-MOVED_OUT Only)
-- ============================================================================

create or replace function public.landlord_update_tenant(
  p_tenant_id uuid,
  p_property_id uuid,
  p_room_id uuid,
  p_full_name text,
  p_move_in_date date,
  p_monthly_rent numeric,
  p_security_deposit numeric default 0,
  p_rent_due_day smallint default null,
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
  v_landlord_id uuid := public.current_landlord_id();
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_emergency text := nullif(trim(coalesce(p_emergency_contact, '')), '');
  v_tenant record;
  v_prop_active boolean;
  v_room record;
  v_reserved_count integer;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_tenant_id is null or p_property_id is null or p_room_id is null or p_move_in_date is null then
    raise exception 'Tenant, property, room, and move-in date are required' using errcode = '22023';
  end if;

  if length(v_full_name) = 0 or length(v_full_name) > 120 then
    raise exception 'Tenant full name is required and must be 120 characters or fewer'
      using errcode = '22023';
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

  if p_rent_due_day is not null and (p_rent_due_day < 1 or p_rent_due_day > 31) then
    raise exception 'Rent due day must be between 1 and 31' using errcode = '22023';
  end if;

  if p_monthly_rent is null
     or not (p_monthly_rent between 0 and 9999999999.99)
     or round(p_monthly_rent, 2) <> p_monthly_rent then
    raise exception 'Monthly rent must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if p_security_deposit is null
     or not (p_security_deposit between 0 and 9999999999.99)
     or round(p_security_deposit, 2) <> p_security_deposit then
    raise exception 'Security deposit must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  -- Lock target property & room first (top-down lock order), then tenant
  select p.is_active
    into v_prop_active
    from public.properties p
   where p.id = p_property_id
     and p.landlord_id = v_landlord_id
     for share;

  if not found or not v_prop_active then
    raise exception 'Selected property is not available' using errcode = '22023';
  end if;

  select r.id, r.capacity, r.is_active, r.is_under_maintenance
    into v_room
    from public.rooms r
   where r.id = p_room_id
     and r.property_id = p_property_id
     and r.landlord_id = v_landlord_id
     for update;

  if not found or not v_room.is_active or v_room.is_under_maintenance then
    raise exception 'Selected room is unavailable or under maintenance' using errcode = '22023';
  end if;

  select *
    into v_tenant
    from public.tenants t
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;

  if v_tenant.status = 'MOVED_OUT' then
    raise exception 'Cannot edit a moved-out tenant record' using errcode = '22023';
  end if;

  if v_tenant.room_id is distinct from p_room_id then
    select count(*)::integer
      into v_reserved_count
      from public.tenants t
     where t.room_id = p_room_id
       and t.landlord_id = v_landlord_id
       and t.id <> p_tenant_id
       and t.status in ('ACTIVE', 'PENDING_INVITE');

    if v_reserved_count >= v_room.capacity then
      raise exception 'Target room is at full capacity' using errcode = '22023';
    end if;
  end if;

  update public.tenants
     set property_id = p_property_id,
         room_id = p_room_id,
         full_name = v_full_name,
         phone = v_phone,
         address = v_address,
         emergency_contact = v_emergency,
         move_in_date = p_move_in_date,
         rent_due_day = p_rent_due_day,
         monthly_rent = p_monthly_rent,
         security_deposit = p_security_deposit
   where id = p_tenant_id
     and landlord_id = v_landlord_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'TENANT_UPDATED',
    'tenants',
    p_tenant_id,
    jsonb_build_object(
      'property_id', p_property_id,
      'room_id', p_room_id,
      'monthly_rent', p_monthly_rent
    )
  );

  return jsonb_build_object('id', p_tenant_id);
end;
$$;

-- ============================================================================
-- 4. Move Out Tenant (Frees Room Occupancy, Revokes Pending Invites, Keeps History)
-- ============================================================================

create or replace function public.landlord_move_out_tenant(
  p_tenant_id uuid,
  p_move_out_date date default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_tenant record;
  v_tz text;
  v_effective_date date;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_tenant_id is null then
    raise exception 'Tenant ID is required' using errcode = '22023';
  end if;

  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer' using errcode = '22023';
  end if;

  select t.*
    into v_tenant
    from public.tenants t
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;

  if v_tenant.status = 'MOVED_OUT' then
    return jsonb_build_object(
      'id', p_tenant_id,
      'status', 'MOVED_OUT',
      'move_out_date', v_tenant.move_out_date
    );
  end if;

  select coalesce(tz.name, 'Asia/Manila')
    into v_tz
    from public.properties p
    left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
   where p.id = v_tenant.property_id;

  v_effective_date := coalesce(p_move_out_date, (now() at time zone coalesce(v_tz, 'Asia/Manila'))::date);
  if v_effective_date < v_tenant.move_in_date then
    raise exception 'Move-out date cannot be earlier than move-in date' using errcode = '22023';
  end if;

  update public.tenants
     set status = 'MOVED_OUT',
         move_out_date = v_effective_date
   where id = p_tenant_id
     and landlord_id = v_landlord_id;

  update public.invitations
     set status = 'REVOKED'
   where tenant_id = p_tenant_id
     and landlord_id = v_landlord_id
     and status = 'PENDING';

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'TENANT_MOVED_OUT',
    'tenants',
    p_tenant_id,
    jsonb_build_object('move_out_date', v_effective_date, 'reason', v_reason)
  );

  return jsonb_build_object(
    'id', p_tenant_id,
    'status', 'MOVED_OUT',
    'move_out_date', v_effective_date
  );
end;
$$;

-- ============================================================================
-- 5. Reissue Invitation for PENDING_INVITE Tenant (Revokes Old Pending Token)
-- ============================================================================

create or replace function public.landlord_reissue_invitation(
  p_tenant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_lookup record;
  v_prop_active boolean;
  v_room record;
  v_tenant record;
  v_reserved_count integer;
  v_inv_id uuid;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz := now() + interval '72 hours';
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  -- Unlocked lookup to determine parent property & room for strict top-down lock order
  select t.property_id, t.room_id
    into v_lookup
    from public.tenants t
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id;

  if not found then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;

  if v_lookup.room_id is null then
    raise exception 'Assigned room is currently unavailable' using errcode = '22023';
  end if;

  -- Top-down locks: properties FOR SHARE -> rooms FOR UPDATE -> tenants FOR UPDATE -> invitations
  select p.is_active
    into v_prop_active
    from public.properties p
   where p.id = v_lookup.property_id
     and p.landlord_id = v_landlord_id
     for share;

  select r.id, r.capacity, r.is_active, r.is_under_maintenance
    into v_room
    from public.rooms r
   where r.id = v_lookup.room_id
     and r.property_id = v_lookup.property_id
     and r.landlord_id = v_landlord_id
     for update;

  select *
    into v_tenant
    from public.tenants t
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;

  if v_tenant.property_id <> v_lookup.property_id or v_tenant.room_id is distinct from v_lookup.room_id then
    raise exception 'Invitation state changed. Please try again' using errcode = '40001';
  end if;

  if v_tenant.status <> 'PENDING_INVITE' then
    raise exception 'Invitations can only be reissued for pending tenants' using errcode = '22023';
  end if;

  if not coalesce(v_prop_active, false) then
    raise exception 'Selected property is not available' using errcode = '22023';
  end if;

  if v_room.id is null or not v_room.is_active or v_room.is_under_maintenance then
    raise exception 'Assigned room is currently unavailable' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_reserved_count
    from public.tenants t
   where t.room_id = v_tenant.room_id
     and t.landlord_id = v_landlord_id
     and t.id <> p_tenant_id
     and t.status in ('ACTIVE', 'PENDING_INVITE');

  if v_reserved_count >= v_room.capacity then
    raise exception 'Assigned room is at full capacity' using errcode = '22023';
  end if;

  update public.invitations
     set status = 'REVOKED'
   where tenant_id = p_tenant_id
     and landlord_id = v_landlord_id
     and status = 'PENDING';

  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(convert_to(v_raw_token, 'UTF8'), 'sha256'), 'hex');

  insert into public.invitations (
    landlord_id,
    tenant_id,
    email,
    token_hash,
    status,
    expires_at,
    created_by
  )
  values (
    v_landlord_id,
    p_tenant_id,
    lower(v_tenant.email),
    v_token_hash,
    'PENDING',
    v_expires_at,
    v_uid
  )
  returning id into v_inv_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'INVITATION_REISSUED',
    'invitations',
    v_inv_id,
    jsonb_build_object('tenant_id', p_tenant_id, 'expires_at', v_expires_at)
  );

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'invitation_id', v_inv_id,
    'activation_token', v_raw_token,
    'expires_at', v_expires_at
  );
end;
$$;

-- ============================================================================
-- 6. Revoke Pending Invitation
-- ============================================================================

create or replace function public.landlord_revoke_invitation(
  p_invitation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_tenant_id uuid;
  v_inv record;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  -- Lock parent tenant FOR SHARE before invitation FOR UPDATE (strict top-down order)
  select i.tenant_id
    into v_tenant_id
    from public.invitations i
   where i.id = p_invitation_id
     and i.landlord_id = v_landlord_id;

  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;

  perform 1
    from public.tenants t
   where t.id = v_tenant_id
     and t.landlord_id = v_landlord_id
     for share;

  select *
    into v_inv
    from public.invitations i
   where i.id = p_invitation_id
     and i.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;

  if v_inv.status = 'REVOKED' then
    return jsonb_build_object('id', p_invitation_id, 'status', 'REVOKED');
  end if;

  if v_inv.status <> 'PENDING' then
    raise exception 'Only pending invitations can be revoked' using errcode = '22023';
  end if;

  update public.invitations
     set status = 'REVOKED'
   where id = p_invitation_id
     and landlord_id = v_landlord_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'INVITATION_REVOKED',
    'invitations',
    p_invitation_id,
    jsonb_build_object('tenant_id', v_inv.tenant_id)
  );

  return jsonb_build_object('id', p_invitation_id, 'status', 'REVOKED');
end;
$$;

-- ============================================================================
-- 7. Public Invitation Preview (Constant-Shape Generic Failure; 256-Bit Token)
-- ============================================================================

create or replace function public.preview_tenant_invitation(
  p_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_token text := trim(coalesce(p_token, ''));
  v_hash text;
  v_row record;
begin
  if length(v_token) < 32 or length(v_token) > 256 then
    return jsonb_build_object('valid', false);
  end if;

  v_hash := encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex');

  select
    t.full_name as tenant_name,
    i.email,
    p.name as property_name,
    r.room_number,
    i.expires_at
    into v_row
    from public.invitations i
    join public.tenants t
      on t.id = i.tenant_id
     and t.landlord_id = i.landlord_id
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = t.landlord_id
    join public.rooms r
      on r.id = t.room_id
     and r.landlord_id = t.landlord_id
    join public.landlord_profiles lp
      on lp.id = i.landlord_id
    join public.users lu
      on lu.id = lp.user_id
    join public.subscriptions s
      on s.landlord_id = i.landlord_id
   where i.token_hash = v_hash
     and i.status = 'PENDING'
     and i.expires_at > now()
     and t.status = 'PENDING_INVITE'
     and t.user_id is null
     and p.is_active = true
     and r.is_active = true
     and r.is_under_maintenance = false
     and lu.role = 'LANDLORD'
     and lu.account_status = 'ACTIVE'
     and (
       (s.status = 'TRIAL' and now() < s.trial_ends_at)
       or (s.status = 'ACTIVE' and (s.current_period_ends_at is null or now() < s.current_period_ends_at))
     )
     and (
       select count(*)::integer
         from public.tenants active_t
        where active_t.room_id = r.id
          and active_t.landlord_id = i.landlord_id
          and active_t.status = 'ACTIVE'
     ) < r.capacity;

  if not found then
    return jsonb_build_object('valid', false);
  end if;

  return jsonb_build_object(
    'valid', true,
    'tenant_name', v_row.tenant_name,
    'email', v_row.email,
    'property_name', v_row.property_name,
    'room_number', v_row.room_number,
    'expires_at', v_row.expires_at
  );
end;
$$;

-- ============================================================================
-- 8. Accept Tenant Invitation (Top-Down Locks, Email Verification, TENANT Role)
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
  v_attempt integer := 0;
  v_locked boolean := false;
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

  -- Acquire locks strictly top-down: properties FOR SHARE -> rooms FOR UPDATE -> tenants FOR UPDATE -> invitations FOR UPDATE
  while v_attempt < 2 and not v_locked loop
    v_attempt := v_attempt + 1;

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

    if v_tenant.property_id = v_lookup.property_id
       and v_tenant.room_id is not distinct from v_lookup.room_id then
      v_locked := true;
    end if;
  end loop;

  if not v_locked then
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

  -- Serialize user row provisioning for v_uid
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

-- ============================================================================
-- 9. Align Phase 06 Property & Room Guards with PENDING_INVITE Reserved Slots
-- ============================================================================

create or replace function public.landlord_save_property(
  p_id uuid default null,
  p_name text default '',
  p_address text default '',
  p_description text default null,
  p_contact_phone text default null,
  p_contact_email text default null,
  p_timezone text default 'Asia/Manila',
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_name text := trim(coalesce(p_name, ''));
  v_address text := trim(coalesce(p_address, ''));
  v_description text := nullif(trim(coalesce(p_description, '')), '');
  v_contact_phone text := nullif(trim(coalesce(p_contact_phone, '')), '');
  v_contact_email text := nullif(trim(coalesce(p_contact_email, '')), '');
  v_tz text := trim(coalesce(p_timezone, ''));
  v_is_active boolean := coalesce(p_is_active, true);
  v_assigned_tenants integer := 0;
  v_result_id uuid;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if length(v_name) = 0 or length(v_name) > 150 then
    raise exception 'Property name is required and must be 150 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_address) = 0 or length(v_address) > 300 then
    raise exception 'Property address is required and must be 300 characters or fewer'
      using errcode = '22023';
  end if;

  if v_description is not null and length(v_description) > 1000 then
    raise exception 'Description must be 1000 characters or fewer' using errcode = '22023';
  end if;

  if v_contact_phone is not null and length(v_contact_phone) > 40 then
    raise exception 'Contact phone must be 40 characters or fewer' using errcode = '22023';
  end if;

  if v_contact_email is not null and (
    length(v_contact_email) > 254
    or v_contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Invalid contact email address' using errcode = '22023';
  end if;

  if v_tz = '' or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    raise exception 'Invalid IANA timezone' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.properties (
      landlord_id,
      name,
      address,
      description,
      contact_phone,
      contact_email,
      timezone,
      is_active
    )
    values (
      v_landlord_id,
      v_name,
      v_address,
      v_description,
      v_contact_phone,
      v_contact_email,
      v_tz,
      v_is_active
    )
    returning id into v_result_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'PROPERTY_CREATED',
      'properties',
      v_result_id,
      jsonb_build_object('name', v_name, 'timezone', v_tz)
    );
  else
    perform 1
      from public.properties p
     where p.id = p_id
       and p.landlord_id = v_landlord_id
       for update;

    if not found then
      raise exception 'Property not found' using errcode = 'P0002';
    end if;

    if not v_is_active then
      select count(*)::integer
        into v_assigned_tenants
        from public.tenants t
       where t.property_id = p_id
         and t.landlord_id = v_landlord_id
         and t.status in ('ACTIVE', 'PENDING_INVITE');

      if v_assigned_tenants > 0 then
        raise exception 'Cannot deactivate a property that has active tenants'
          using errcode = '22023';
      end if;
    end if;

    update public.properties
       set name = v_name,
           address = v_address,
           description = v_description,
           contact_phone = v_contact_phone,
           contact_email = v_contact_email,
           timezone = v_tz,
           is_active = v_is_active
     where id = p_id
       and landlord_id = v_landlord_id;

    v_result_id := p_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'PROPERTY_UPDATED',
      'properties',
      v_result_id,
      jsonb_build_object('name', v_name, 'is_active', v_is_active, 'timezone', v_tz)
    );
  end if;

  return jsonb_build_object('id', v_result_id);
end;
$$;

create or replace function public.landlord_list_rooms(
  p_property_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_landlord_id uuid := public.current_landlord_id();
  v_rows jsonb;
begin
  if v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  with tenant_info as (
    select
      t.id,
      t.room_id,
      t.full_name,
      t.email,
      t.monthly_rent,
      t.move_in_date
    from public.tenants t
    where t.landlord_id = v_landlord_id
      and t.status = 'ACTIVE'
      and t.room_id is not null
      and (p_property_id is null or t.property_id = p_property_id)
  ),
  room_tenants as (
    select
      ti.room_id,
      count(*)::integer as active_count,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', ti.id,
            'full_name', ti.full_name,
            'email', ti.email,
            'monthly_rent', ti.monthly_rent,
            'move_in_date', ti.move_in_date
          )
          order by ti.full_name
        ),
        '[]'::jsonb
      ) as tenants_json
    from tenant_info ti
    group by ti.room_id
  ),
  pending_invites as (
    select
      t.room_id,
      count(*)::integer as pending_count
    from public.tenants t
    where t.landlord_id = v_landlord_id
      and t.status = 'PENDING_INVITE'
      and t.room_id is not null
      and (p_property_id is null or t.property_id = p_property_id)
    group by t.room_id
  ),
  room_bills as (
    select
      ti.room_id,
      count(*) filter (where b.balance = 0)::integer as paid_bills,
      count(*) filter (
        where b.balance > 0
          and b.due_date >= (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date
          and b.amount_paid > 0
      )::integer as partial_bills,
      count(*) filter (
        where b.balance > 0
          and b.due_date >= (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date
          and b.amount_paid = 0
      )::integer as unpaid_bills,
      count(*) filter (
        where b.balance > 0
          and b.due_date < (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date
      )::integer as overdue_bills
    from tenant_info ti
    join public.rental_bills b
      on b.tenant_id = ti.id
     and b.room_id = ti.room_id
     and b.landlord_id = v_landlord_id
     and b.status <> 'VOID'
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = v_landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    group by ti.room_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'property_id', r.property_id,
        'property_name', p.name,
        'room_number', r.room_number,
        'room_type', r.room_type,
        'capacity', r.capacity,
        'monthly_rate', r.monthly_rate,
        'description', r.description,
        'is_under_maintenance', r.is_under_maintenance,
        'is_active', r.is_active,
        'active_tenant_count', coalesce(rt.active_count, 0),
        'pending_invite_count', coalesce(pi.pending_count, 0),
        'room_status', case
          when r.is_under_maintenance then 'UNDER_MAINTENANCE'
          when coalesce(rt.active_count, 0) >= r.capacity then 'FULL'
          when coalesce(rt.active_count, 0) > 0 then 'OCCUPIED'
          else 'AVAILABLE'
        end,
        'paid_bills', coalesce(rb.paid_bills, 0),
        'partial_bills', coalesce(rb.partial_bills, 0),
        'unpaid_bills', coalesce(rb.unpaid_bills, 0),
        'overdue_bills', coalesce(rb.overdue_bills, 0),
        'active_tenants', coalesce(rt.tenants_json, '[]'::jsonb)
      )
      order by p.name, r.is_active desc, r.room_number
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.rooms r
    join public.properties p
      on p.id = r.property_id
     and p.landlord_id = v_landlord_id
    left join room_tenants rt on rt.room_id = r.id
    left join pending_invites pi on pi.room_id = r.id
    left join room_bills rb on rb.room_id = r.id
   where r.landlord_id = v_landlord_id
     and (p_property_id is null or r.property_id = p_property_id);

  return v_rows;
end;
$$;

create or replace function public.landlord_save_room(
  p_id uuid default null,
  p_property_id uuid default null,
  p_room_number text default '',
  p_room_type text default '',
  p_capacity integer default 1,
  p_monthly_rate numeric default 0,
  p_description text default null,
  p_is_under_maintenance boolean default false,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_room_number text := trim(coalesce(p_room_number, ''));
  v_room_type text := trim(coalesce(p_room_type, ''));
  v_description text := nullif(trim(coalesce(p_description, '')), '');
  v_is_maintenance boolean := coalesce(p_is_under_maintenance, false);
  v_is_active boolean := coalesce(p_is_active, true);
  v_prop_active boolean;
  v_existing record;
  v_reserved_tenants integer := 0;
  v_result_id uuid;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_property_id is null then
    raise exception 'Property is required' using errcode = '22023';
  end if;

  if length(v_room_number) = 0 or length(v_room_number) > 40 then
    raise exception 'Room number is required and must be 40 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_room_type) = 0 or length(v_room_type) > 60 then
    raise exception 'Room type is required and must be 60 characters or fewer'
      using errcode = '22023';
  end if;

  if p_capacity is null or p_capacity < 1 or p_capacity > 500 then
    raise exception 'Capacity must be between 1 and 500' using errcode = '22023';
  end if;

  if p_monthly_rate is null
     or not (p_monthly_rate between 0 and 9999999999.99)
     or round(p_monthly_rate, 2) <> p_monthly_rate then
    raise exception 'Monthly rate must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if v_description is not null and length(v_description) > 1000 then
    raise exception 'Description must be 1000 characters or fewer' using errcode = '22023';
  end if;

  select p.is_active
    into v_prop_active
    from public.properties p
   where p.id = p_property_id
     and p.landlord_id = v_landlord_id
     for share;

  if not found then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;

  if p_id is null then
    if not v_prop_active then
      raise exception 'Cannot add a room to an inactive property' using errcode = '22023';
    end if;

    insert into public.rooms (
      landlord_id,
      property_id,
      room_number,
      room_type,
      capacity,
      monthly_rate,
      description,
      is_under_maintenance,
      is_active
    )
    values (
      v_landlord_id,
      p_property_id,
      v_room_number,
      v_room_type,
      p_capacity,
      p_monthly_rate,
      v_description,
      v_is_maintenance,
      v_is_active
    )
    returning id into v_result_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'ROOM_CREATED',
      'rooms',
      v_result_id,
      jsonb_build_object(
        'property_id', p_property_id,
        'room_number', v_room_number,
        'capacity', p_capacity,
        'monthly_rate', p_monthly_rate
      )
    );
  else
    select r.id, r.property_id
      into v_existing
      from public.rooms r
     where r.id = p_id
       and r.landlord_id = v_landlord_id
       for update;

    if not found then
      raise exception 'Room not found' using errcode = 'P0002';
    end if;

    select count(*)::integer
      into v_reserved_tenants
      from public.tenants t
     where t.room_id = p_id
       and t.landlord_id = v_landlord_id
       and t.status in ('ACTIVE', 'PENDING_INVITE');

    if v_existing.property_id <> p_property_id then
      raise exception 'Cannot move an existing room to another property'
        using errcode = '22023';
    end if;

    if v_is_active and not v_prop_active then
      raise exception 'Cannot activate a room in an inactive property'
        using errcode = '22023';
    end if;

    if p_capacity < v_reserved_tenants then
      raise exception 'Capacity cannot be lower than current active tenant count'
        using errcode = '22023';
    end if;

    if (v_is_maintenance or not v_is_active) and v_reserved_tenants > 0 then
      raise exception 'Cannot mark a room as under maintenance or inactive while it has active tenants'
        using errcode = '22023';
    end if;

    update public.rooms
       set room_number = v_room_number,
           room_type = v_room_type,
           capacity = p_capacity,
           monthly_rate = p_monthly_rate,
           description = v_description,
           is_under_maintenance = v_is_maintenance,
           is_active = v_is_active
     where id = p_id
       and landlord_id = v_landlord_id;

    v_result_id := p_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'ROOM_UPDATED',
      'rooms',
      v_result_id,
      jsonb_build_object(
        'room_number', v_room_number,
        'capacity', p_capacity,
        'monthly_rate', p_monthly_rate,
        'is_under_maintenance', v_is_maintenance,
        'is_active', v_is_active
      )
    );
  end if;

  return jsonb_build_object('id', v_result_id);
end;
$$;

revoke all on function public.landlord_list_tenants(uuid) from public, anon;
revoke all on function public.landlord_create_tenant_with_invite(uuid, uuid, text, text, date, numeric, numeric, smallint, text, text, text) from public, anon;
revoke all on function public.landlord_update_tenant(uuid, uuid, uuid, text, date, numeric, numeric, smallint, text, text, text) from public, anon;
revoke all on function public.landlord_move_out_tenant(uuid, date, text) from public, anon;
revoke all on function public.landlord_reissue_invitation(uuid) from public, anon;
revoke all on function public.landlord_revoke_invitation(uuid) from public, anon;
revoke all on function public.preview_tenant_invitation(text) from public;
revoke all on function public.accept_tenant_invitation(text) from public, anon;
revoke all on function public.landlord_save_property(uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.landlord_list_rooms(uuid) from public, anon;
revoke all on function public.landlord_save_room(uuid, uuid, text, text, integer, numeric, text, boolean, boolean) from public, anon;

grant execute on function public.landlord_list_tenants(uuid) to authenticated;
grant execute on function public.landlord_create_tenant_with_invite(uuid, uuid, text, text, date, numeric, numeric, smallint, text, text, text) to authenticated;
grant execute on function public.landlord_update_tenant(uuid, uuid, uuid, text, date, numeric, numeric, smallint, text, text, text) to authenticated;
grant execute on function public.landlord_move_out_tenant(uuid, date, text) to authenticated;
grant execute on function public.landlord_reissue_invitation(uuid) to authenticated;
grant execute on function public.landlord_revoke_invitation(uuid) to authenticated;
grant execute on function public.preview_tenant_invitation(text) to anon, authenticated;
grant execute on function public.accept_tenant_invitation(text) to authenticated;
grant execute on function public.landlord_save_property(uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.landlord_list_rooms(uuid) to authenticated;
grant execute on function public.landlord_save_room(uuid, uuid, text, text, integer, numeric, text, boolean, boolean) to authenticated;
