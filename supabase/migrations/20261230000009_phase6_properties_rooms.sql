-- BoardMate Phase 06: Properties & Rooms Management RPCs
-- Security invariants:
--   - Drops direct landlord INSERT/UPDATE policies on properties & rooms so all writes pass through validated, audited RPCs
--   - All RPCs derive landlord_id strictly from public.current_landlord_id() (never accept client landlord_id)
--   - All RPCs enforce public.current_landlord_has_active_subscription()
--   - All SECURITY DEFINER RPCs use SET search_path = '' and NEVER inspect current_user
--   - Occupancy counts, 4-state room status, and active-tenant bill counts are strictly derived (zero manual counters)
--   - Capacity, maintenance, deactivation, NaN/Infinity rate, email, and IANA timezone invariants enforced in SQL

drop policy if exists "landlord_insert_properties" on public.properties;
drop policy if exists "landlord_update_properties" on public.properties;
drop policy if exists "landlord_insert_rooms" on public.rooms;
drop policy if exists "landlord_update_rooms" on public.rooms;

revoke insert, update on table public.properties, public.rooms from authenticated;

create unique index if not exists rooms_property_room_number_lower_uidx
  on public.rooms (property_id, lower(trim(room_number)));

-- ============================================================================
-- 1. List Landlord Properties with Derived Room & Occupancy Summaries
-- ============================================================================

create or replace function public.landlord_list_properties()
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

  with room_occ as (
    select
      r.id,
      r.property_id,
      r.capacity,
      r.is_under_maintenance,
      count(t.id)::integer as active_count
    from public.rooms r
    left join public.tenants t
      on t.room_id = r.id
     and t.landlord_id = v_landlord_id
     and t.status = 'ACTIVE'
    where r.landlord_id = v_landlord_id
      and r.is_active = true
    group by r.id, r.property_id, r.capacity, r.is_under_maintenance
  ),
  prop_stats as (
    select
      ro.property_id,
      count(*)::integer as total_rooms,
      count(*) filter (where not ro.is_under_maintenance and ro.active_count > 0)::integer as occupied_rooms,
      count(*) filter (where not ro.is_under_maintenance and ro.active_count = 0)::integer as available_rooms,
      count(*) filter (where not ro.is_under_maintenance and ro.active_count >= ro.capacity)::integer as full_rooms,
      count(*) filter (where ro.is_under_maintenance)::integer as maintenance_rooms,
      coalesce(sum(ro.capacity) filter (where not ro.is_under_maintenance), 0)::integer as total_capacity,
      coalesce(sum(ro.active_count), 0)::integer as active_tenants
    from room_occ ro
    group by ro.property_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'address', p.address,
        'description', p.description,
        'contact_phone', p.contact_phone,
        'contact_email', p.contact_email,
        'timezone', p.timezone,
        'is_active', p.is_active,
        'total_rooms', coalesce(ps.total_rooms, 0),
        'occupied_rooms', coalesce(ps.occupied_rooms, 0),
        'available_rooms', coalesce(ps.available_rooms, 0),
        'full_rooms', coalesce(ps.full_rooms, 0),
        'maintenance_rooms', coalesce(ps.maintenance_rooms, 0),
        'total_capacity', coalesce(ps.total_capacity, 0),
        'active_tenants', coalesce(ps.active_tenants, 0),
        'created_at', p.created_at
      )
      order by p.is_active desc, p.created_at desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.properties p
    left join prop_stats ps on ps.property_id = p.id
   where p.landlord_id = v_landlord_id;

  return v_rows;
end;
$$;

-- ============================================================================
-- 2. Create or Update Property (Validated & Audited)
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
  v_active_tenants integer := 0;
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
        into v_active_tenants
        from public.tenants t
       where t.property_id = p_id
         and t.landlord_id = v_landlord_id
         and t.status = 'ACTIVE';

      if v_active_tenants > 0 then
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

-- ============================================================================
-- 3. List Landlord Rooms with Derived Occupancy, Status & Active-Tenant Bills
-- ============================================================================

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
    left join room_bills rb on rb.room_id = r.id
   where r.landlord_id = v_landlord_id
     and (p_property_id is null or r.property_id = p_property_id);

  return v_rows;
end;
$$;

-- ============================================================================
-- 4. Create or Update Room (Validated, Capacity/Maintenance-Guarded & Audited)
-- ============================================================================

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
  v_active_tenants integer := 0;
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

  -- Top-down FOR SHARE lock serializes against concurrent property deactivation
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
      into v_active_tenants
      from public.tenants t
     where t.room_id = p_id
       and t.landlord_id = v_landlord_id
       and t.status = 'ACTIVE';

    if v_existing.property_id <> p_property_id then
      raise exception 'Cannot move an existing room to another property'
        using errcode = '22023';
    end if;

    if v_is_active and not v_prop_active then
      raise exception 'Cannot activate a room in an inactive property'
        using errcode = '22023';
    end if;

    if p_capacity < v_active_tenants then
      raise exception 'Capacity cannot be lower than current active tenant count'
        using errcode = '22023';
    end if;

    if (v_is_maintenance or not v_is_active) and v_active_tenants > 0 then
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

revoke all on function public.landlord_list_properties() from public, anon;
revoke all on function public.landlord_save_property(uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.landlord_list_rooms(uuid) from public, anon;
revoke all on function public.landlord_save_room(uuid, uuid, text, text, integer, numeric, text, boolean, boolean) from public, anon;

grant execute on function public.landlord_list_properties() to authenticated;
grant execute on function public.landlord_save_property(uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.landlord_list_rooms(uuid) to authenticated;
grant execute on function public.landlord_save_room(uuid, uuid, text, text, integer, numeric, text, boolean, boolean) to authenticated;
