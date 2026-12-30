-- BoardMate Phase 08: Billing & Atomic Multi-Bill Payment Allocations RPCs
-- Security & Financial Invariants:
--   - Drops direct landlord INSERT/UPDATE policies and revokes table grants on rental_bills
--     (payments and payment_allocations are already RPC-only since Phase 02)
--   - Zero client-supplied landlord_id; derived strictly from current_landlord_id() + active subscription
--   - All SECURITY DEFINER RPCs use SET search_path = '' and NEVER inspect current_user
--   - Deterministic lock order (tenants FOR SHARE -> rental_bills ORDER BY b.id ASC FOR UPDATE -> payments FOR UPDATE)
--   - Non-negative bill balances, exact multi-bill allocation conservation, and append-only immutable reversals
--   - Timezone-aware effective bill status & days_overdue using property IANA timezone (fallback 'Asia/Manila')

drop policy if exists "landlord_insert_rental_bills" on public.rental_bills;
drop policy if exists "landlord_update_rental_bills" on public.rental_bills;

revoke insert, update on table public.rental_bills from authenticated;

-- ============================================================================
-- 1. List Landlord Rental Bills (Timezone-Aware Effective Status & Days Overdue)
-- ============================================================================

create or replace function public.landlord_list_bills(
  p_property_id uuid default null,
  p_tenant_id uuid default null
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

  with bill_calc as (
    select
      b.id,
      b.tenant_id,
      t.full_name as tenant_name,
      t.email as tenant_email,
      t.status as tenant_status,
      b.property_id,
      p.name as property_name,
      b.room_id,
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
    from public.rental_bills b
    join public.tenants t
      on t.id = b.tenant_id
     and t.landlord_id = v_landlord_id
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = v_landlord_id
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = v_landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where b.landlord_id = v_landlord_id
      and (p_property_id is null or b.property_id = p_property_id)
      and (p_tenant_id is null or b.tenant_id = p_tenant_id)
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', bc.id,
        'tenant_id', bc.tenant_id,
        'tenant_name', bc.tenant_name,
        'tenant_email', bc.tenant_email,
        'tenant_status', bc.tenant_status,
        'property_id', bc.property_id,
        'property_name', bc.property_name,
        'room_id', bc.room_id,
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
-- 2. Create Single Itemized Rental Bill
-- ============================================================================

create or replace function public.landlord_create_bill(
  p_tenant_id uuid,
  p_billing_period_start date,
  p_billing_period_end date,
  p_due_date date,
  p_base_rent numeric,
  p_adjustments numeric default 0,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_amount_due numeric(12,2);
  v_tenant record;
  v_tz text;
  v_local_today date;
  v_initial_status public.bill_status;
  v_bill_id uuid;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_tenant_id is null or p_billing_period_start is null or p_billing_period_end is null or p_due_date is null then
    raise exception 'Tenant, billing period, and due date are required' using errcode = '22023';
  end if;

  if p_billing_period_end < p_billing_period_start then
    raise exception 'Billing period end date cannot be earlier than start date' using errcode = '22023';
  end if;

  if v_notes is not null and length(v_notes) > 500 then
    raise exception 'Notes must be 500 characters or fewer' using errcode = '22023';
  end if;

  if p_base_rent is null
     or not (p_base_rent between 0 and 9999999999.99)
     or round(p_base_rent, 2) <> p_base_rent then
    raise exception 'Base rent must be a finite value between 0 and 9999999999.99 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if p_adjustments is null
     or not (p_adjustments between -9999999999.99 and 9999999999.99)
     or round(p_adjustments, 2) <> p_adjustments then
    raise exception 'Adjustments must be a finite value with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if not ((p_base_rent + p_adjustments) between 0.01 and 9999999999.99) then
    raise exception 'Total amount due must be greater than 0 and within allowed limits'
      using errcode = '22023';
  end if;

  v_amount_due := (p_base_rent + p_adjustments)::numeric(12,2);

  select t.id, t.property_id, t.room_id, t.status
    into v_tenant
    from public.tenants t
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = v_landlord_id
     and p.is_active = true
    join public.rooms r
      on r.id = t.room_id
     and r.landlord_id = v_landlord_id
     and r.is_active = true
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     for share of t;

  if not found then
    raise exception 'Bills can only be created for active tenants assigned to a room'
      using errcode = '22023';
  end if;

  if v_tenant.status <> 'ACTIVE' or v_tenant.room_id is null then
    raise exception 'Bills can only be created for active tenants assigned to a room'
      using errcode = '22023';
  end if;

  select coalesce(tz.name, 'Asia/Manila')
    into v_tz
    from public.properties p
    left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
   where p.id = v_tenant.property_id
     and p.landlord_id = v_landlord_id;

  v_local_today := (now() at time zone coalesce(v_tz, 'Asia/Manila'))::date;
  v_initial_status := case
    when p_due_date < v_local_today then 'OVERDUE'::public.bill_status
    else 'UNPAID'::public.bill_status
  end;

  insert into public.rental_bills (
    landlord_id,
    tenant_id,
    property_id,
    room_id,
    billing_period_start,
    billing_period_end,
    due_date,
    base_rent,
    adjustments,
    amount_due,
    amount_paid,
    status,
    notes
  )
  values (
    v_landlord_id,
    p_tenant_id,
    v_tenant.property_id,
    v_tenant.room_id,
    p_billing_period_start,
    p_billing_period_end,
    p_due_date,
    p_base_rent,
    p_adjustments,
    v_amount_due,
    0,
    v_initial_status,
    v_notes
  )
  returning id into v_bill_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'BILL_CREATED',
    'rental_bills',
    v_bill_id,
    jsonb_build_object(
      'tenant_id', p_tenant_id,
      'billing_period_start', p_billing_period_start,
      'billing_period_end', p_billing_period_end,
      'due_date', p_due_date,
      'amount_due', v_amount_due
    )
  );

  return jsonb_build_object('id', v_bill_id, 'amount_due', v_amount_due);
end;
$$;

-- ============================================================================
-- 3. Batch Generate Monthly Bills for Active Tenants (Idempotent Per Period)
-- ============================================================================

create or replace function public.landlord_generate_monthly_bills(
  p_billing_month date,
  p_property_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_period_start date;
  v_period_end date;
  v_days_in_month integer;
  v_tenant record;
  v_due_day integer;
  v_due_date date;
  v_local_today date;
  v_initial_status public.bill_status;
  v_inserted_id uuid;
  v_created integer := 0;
  v_skipped integer := 0;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_billing_month is null then
    raise exception 'Billing month is required' using errcode = '22023';
  end if;

  if p_property_id is not null and not exists (
    select 1
      from public.properties p
     where p.id = p_property_id
       and p.landlord_id = v_landlord_id
       and p.is_active = true
  ) then
    raise exception 'Selected property is not available' using errcode = '22023';
  end if;

  v_period_start := date_trunc('month', p_billing_month)::date;
  v_period_end := (v_period_start + interval '1 month' - interval '1 day')::date;
  v_days_in_month := extract(day from v_period_end)::integer;

  for v_tenant in
    select
      t.id,
      t.property_id,
      t.room_id,
      t.move_in_date,
      t.rent_due_day,
      t.monthly_rent,
      coalesce(tz.name, 'Asia/Manila') as prop_tz
    from public.tenants t
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = v_landlord_id
     and p.is_active = true
    join public.rooms r
      on r.id = t.room_id
     and r.landlord_id = v_landlord_id
     and r.is_active = true
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where t.landlord_id = v_landlord_id
      and t.status = 'ACTIVE'
      and t.room_id is not null
      and t.monthly_rent > 0
      and t.move_in_date <= v_period_end
      and (p_property_id is null or t.property_id = p_property_id)
    order by t.id asc
    for share of t
  loop
    v_due_day := least(
      greatest(1, coalesce(v_tenant.rent_due_day::integer, extract(day from v_tenant.move_in_date)::integer)),
      v_days_in_month
    );
    v_due_date := v_period_start + (v_due_day - 1);
    v_local_today := (now() at time zone v_tenant.prop_tz)::date;
    v_initial_status := case
      when v_due_date < v_local_today then 'OVERDUE'::public.bill_status
      else 'UNPAID'::public.bill_status
    end;

    v_inserted_id := null;

    insert into public.rental_bills (
      landlord_id,
      tenant_id,
      property_id,
      room_id,
      billing_period_start,
      billing_period_end,
      due_date,
      base_rent,
      adjustments,
      amount_due,
      amount_paid,
      status
    )
    values (
      v_landlord_id,
      v_tenant.id,
      v_tenant.property_id,
      v_tenant.room_id,
      v_period_start,
      v_period_end,
      v_due_date,
      v_tenant.monthly_rent,
      0,
      v_tenant.monthly_rent,
      0,
      v_initial_status
    )
    on conflict (tenant_id, billing_period_start, billing_period_end) where (status <> 'VOID')
    do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      v_created := v_created + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'MONTHLY_BILLS_GENERATED',
    'rental_bills',
    null,
    jsonb_build_object(
      'billing_period_start', v_period_start,
      'billing_period_end', v_period_end,
      'property_id', p_property_id,
      'created_count', v_created,
      'skipped_count', v_skipped
    )
  );

  return jsonb_build_object(
    'created_count', v_created,
    'skipped_count', v_skipped,
    'billing_period_start', v_period_start,
    'billing_period_end', v_period_end
  );
end;
$$;

-- ============================================================================
-- 4. Void an Unpaid Bill (Never Hard-Deletes; Blocks Paid/Partial Bills)
-- ============================================================================

create or replace function public.landlord_void_bill(
  p_bill_id uuid,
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
  v_tenant_id uuid;
  v_bill record;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_bill_id is null then
    raise exception 'Bill ID is required' using errcode = '22023';
  end if;

  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer' using errcode = '22023';
  end if;

  -- Lock parent tenant FOR SHARE -> rental_bills FOR UPDATE (consistent lock order)
  select b.tenant_id
    into v_tenant_id
    from public.rental_bills b
   where b.id = p_bill_id
     and b.landlord_id = v_landlord_id;

  if not found then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;

  perform 1
    from public.tenants t
   where t.id = v_tenant_id
     and t.landlord_id = v_landlord_id
     for share;

  select *
    into v_bill
    from public.rental_bills b
   where b.id = p_bill_id
     and b.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;

  if v_bill.status = 'VOID' then
    return jsonb_build_object('id', p_bill_id, 'status', 'VOID');
  end if;

  if v_bill.amount_paid > 0 then
    raise exception 'Cannot void a bill with allocated payments; reverse payments first'
      using errcode = '22023';
  end if;

  update public.rental_bills
     set status = 'VOID',
         notes = case
           when v_reason is null then notes
           when notes is null then 'Voided: ' || v_reason
           else left(notes || E'\nVoided: ' || v_reason, 1000)
         end
   where id = p_bill_id
     and landlord_id = v_landlord_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'BILL_VOIDED',
    'rental_bills',
    p_bill_id,
    jsonb_build_object('tenant_id', v_bill.tenant_id, 'reason', v_reason)
  );

  return jsonb_build_object('id', p_bill_id, 'status', 'VOID');
end;
$$;

-- ============================================================================
-- 5. List Landlord Payments & Allocations (Append-Only Ledger)
-- ============================================================================

create or replace function public.landlord_list_payments(
  p_tenant_id uuid default null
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

  with alloc_map as (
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
    from public.payment_allocations pa
    join public.rental_bills b
      on b.id = pa.bill_id
     and b.landlord_id = v_landlord_id
    where pa.landlord_id = v_landlord_id
      and (p_tenant_id is null or pa.tenant_id = p_tenant_id)
    group by pa.payment_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pay.id,
        'tenant_id', pay.tenant_id,
        'tenant_name', t.full_name,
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
             and rev.landlord_id = v_landlord_id
        ),
        'created_at', pay.created_at,
        'allocations', coalesce(am.allocations_json, '[]'::jsonb)
      )
      order by pay.payment_date desc, pay.created_at desc, pay.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.payments pay
    join public.tenants t
      on t.id = pay.tenant_id
     and t.landlord_id = v_landlord_id
    left join alloc_map am on am.payment_id = pay.id
   where pay.landlord_id = v_landlord_id
     and (p_tenant_id is null or pay.tenant_id = p_tenant_id);

  return v_rows;
end;
$$;

-- ============================================================================
-- 6. Record Payment Atomically Across One or Multiple Bills (Auto-FIFO or Manual)
-- ============================================================================

create or replace function public.landlord_record_payment(
  p_tenant_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_method public.payment_method,
  p_reference_number text default null,
  p_notes text default null,
  p_allocations jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_ref text := nullif(trim(coalesce(p_reference_number, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_payment_id uuid;
  v_total_open numeric;
  v_locked_bill_ids uuid[] := '{}'::uuid[];
  v_remaining numeric(12,2);
  v_alloc_sum numeric := 0;
  v_alloc_count integer := 0;
  v_locked_count integer := 0;
  v_elem jsonb;
  v_bill_id_text text;
  v_bill_id uuid;
  v_alloc_amt_text text;
  v_alloc_amt_raw numeric;
  v_alloc_amt numeric(12,2);
  v_seen_bills uuid[] := '{}'::uuid[];
  v_bill record;
  v_apply numeric(12,2);
  v_new_paid numeric(12,2);
  v_local_today date;
  v_new_status public.bill_status;
  v_alloc_summary jsonb := '[]'::jsonb;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_tenant_id is null or p_payment_date is null or p_method is null then
    raise exception 'Tenant, payment date, and method are required' using errcode = '22023';
  end if;

  if p_amount is null
     or not (p_amount between 0.01 and 9999999999.99)
     or round(p_amount, 2) <> p_amount then
    raise exception 'Payment amount must be greater than 0 and have at most 2 decimal places'
      using errcode = '22023';
  end if;

  if v_ref is not null and length(v_ref) > 120 then
    raise exception 'Reference number must be 120 characters or fewer' using errcode = '22023';
  end if;

  if v_notes is not null and length(v_notes) > 500 then
    raise exception 'Notes must be 500 characters or fewer' using errcode = '22023';
  end if;

  -- Lock parent tenant FOR SHARE first
  perform 1
    from public.tenants t
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     for share;

  if not found then
    raise exception 'Tenant not found' using errcode = 'P0002';
  end if;

  if p_allocations is not null then
    if jsonb_typeof(p_allocations) <> 'array'
       or jsonb_array_length(p_allocations) = 0
       or jsonb_array_length(p_allocations) > 200 then
      raise exception 'Manual allocations must be a non-empty array of bills' using errcode = '22023';
    end if;

    for v_elem in select * from jsonb_array_elements(p_allocations) loop
      if jsonb_typeof(v_elem) <> 'object' then
        raise exception 'Each allocation item must be an object' using errcode = '22023';
      end if;

      v_bill_id_text := trim(coalesce(v_elem->>'bill_id', ''));
      if v_bill_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Invalid bill ID in payment allocation' using errcode = '22023';
      end if;
      v_bill_id := v_bill_id_text::uuid;

      if v_bill_id = any(v_seen_bills) then
        raise exception 'Duplicate bill IDs in payment allocation' using errcode = '22023';
      end if;
      v_seen_bills := array_append(v_seen_bills, v_bill_id);

      v_alloc_amt_text := trim(coalesce(v_elem->>'amount', ''));
      if v_alloc_amt_text !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
        raise exception 'Each allocation amount must be a positive number with at most 2 decimal places'
          using errcode = '22023';
      end if;
      v_alloc_amt_raw := v_alloc_amt_text::numeric;

      if not (v_alloc_amt_raw between 0.01 and 9999999999.99) then
        raise exception 'Each allocation amount must be greater than 0' using errcode = '22023';
      end if;

      v_alloc_amt := v_alloc_amt_raw::numeric(12,2);
      v_alloc_sum := v_alloc_sum + v_alloc_amt_raw;
      v_alloc_count := v_alloc_count + 1;
    end loop;

    if v_alloc_sum <> p_amount then
      raise exception 'Allocated amounts must equal the total payment amount' using errcode = '22023';
    end if;

    -- Lock target bills in deterministic ORDER BY b.id ASC FOR UPDATE
    select count(*)::integer
      into v_locked_count
      from (
        select b.id
          from public.rental_bills b
         where b.id = any(v_seen_bills)
           and b.tenant_id = p_tenant_id
           and b.landlord_id = v_landlord_id
           and b.status <> 'VOID'
         order by b.id asc
         for update
      ) locked_bills;

    if v_locked_count <> v_alloc_count then
      raise exception 'One or more selected bills are invalid or voided' using errcode = '22023';
    end if;

    insert into public.payments (
      landlord_id,
      tenant_id,
      amount,
      payment_date,
      method,
      reference_number,
      notes,
      is_reversal,
      reverses_payment_id,
      recorded_by
    )
    values (
      v_landlord_id,
      p_tenant_id,
      p_amount,
      p_payment_date,
      p_method,
      v_ref,
      v_notes,
      false,
      null,
      v_uid
    )
    returning id into v_payment_id;

    for v_elem in select * from jsonb_array_elements(p_allocations) loop
      v_bill_id := trim(v_elem->>'bill_id')::uuid;
      v_alloc_amt := trim(v_elem->>'amount')::numeric(12,2);

      select
        b.id,
        b.amount_due,
        b.amount_paid,
        b.balance,
        b.due_date,
        coalesce(tz.name, 'Asia/Manila') as prop_tz
        into v_bill
        from public.rental_bills b
        join public.properties p
          on p.id = b.property_id
         and p.landlord_id = v_landlord_id
        left join pg_catalog.pg_timezone_names tz
          on tz.name = p.timezone
       where b.id = v_bill_id
         and b.tenant_id = p_tenant_id
         and b.landlord_id = v_landlord_id;

      if v_alloc_amt > v_bill.balance then
        raise exception 'Payment amount exceeds open bill balance' using errcode = '22023';
      end if;

      insert into public.payment_allocations (
        landlord_id,
        tenant_id,
        payment_id,
        bill_id,
        amount_allocated
      )
      values (
        v_landlord_id,
        p_tenant_id,
        v_payment_id,
        v_bill.id,
        v_alloc_amt
      );

      v_new_paid := v_bill.amount_paid + v_alloc_amt;
      v_local_today := (now() at time zone v_bill.prop_tz)::date;
      v_new_status := case
        when v_new_paid = v_bill.amount_due then 'PAID'::public.bill_status
        when v_bill.due_date < v_local_today then 'OVERDUE'::public.bill_status
        else 'PARTIAL'::public.bill_status
      end;

      update public.rental_bills
         set amount_paid = v_new_paid,
             status = v_new_status
       where id = v_bill.id
         and landlord_id = v_landlord_id;

      v_alloc_summary := v_alloc_summary || jsonb_build_array(
        jsonb_build_object('bill_id', v_bill.id, 'amount', v_alloc_amt)
      );
    end loop;
  else
    -- Auto-FIFO: lock all open tenant bills in deterministic ORDER BY b.id ASC FOR UPDATE
    -- and capture their exact IDs so the allocation loop only ever touches locked rows.
    select
      coalesce(sum(locked.balance), 0),
      coalesce(array_agg(locked.id), '{}'::uuid[])
      into v_total_open, v_locked_bill_ids
      from (
        select b.id, b.balance
          from public.rental_bills b
         where b.tenant_id = p_tenant_id
           and b.landlord_id = v_landlord_id
           and b.status <> 'VOID'
           and b.balance > 0
         order by b.id asc
         for update
      ) locked;

    if v_total_open <= 0 or p_amount > v_total_open then
      raise exception 'Payment amount exceeds tenant total open balance' using errcode = '22023';
    end if;

    insert into public.payments (
      landlord_id,
      tenant_id,
      amount,
      payment_date,
      method,
      reference_number,
      notes,
      is_reversal,
      reverses_payment_id,
      recorded_by
    )
    values (
      v_landlord_id,
      p_tenant_id,
      p_amount,
      p_payment_date,
      p_method,
      v_ref,
      v_notes,
      false,
      null,
      v_uid
    )
    returning id into v_payment_id;

    v_remaining := p_amount;

    for v_bill in
      select
        b.id,
        b.amount_due,
        b.amount_paid,
        b.balance,
        b.due_date,
        coalesce(tz.name, 'Asia/Manila') as prop_tz
      from public.rental_bills b
      join public.properties p
        on p.id = b.property_id
       and p.landlord_id = v_landlord_id
      left join pg_catalog.pg_timezone_names tz
        on tz.name = p.timezone
      where b.id = any(v_locked_bill_ids)
        and b.tenant_id = p_tenant_id
        and b.landlord_id = v_landlord_id
        and b.status <> 'VOID'
        and b.balance > 0
      order by b.due_date asc, b.billing_period_start asc, b.id asc
    loop
      exit when v_remaining <= 0;

      v_apply := least(v_remaining, v_bill.balance);

      insert into public.payment_allocations (
        landlord_id,
        tenant_id,
        payment_id,
        bill_id,
        amount_allocated
      )
      values (
        v_landlord_id,
        p_tenant_id,
        v_payment_id,
        v_bill.id,
        v_apply
      );

      v_new_paid := v_bill.amount_paid + v_apply;
      v_local_today := (now() at time zone v_bill.prop_tz)::date;
      v_new_status := case
        when v_new_paid = v_bill.amount_due then 'PAID'::public.bill_status
        when v_bill.due_date < v_local_today then 'OVERDUE'::public.bill_status
        else 'PARTIAL'::public.bill_status
      end;

      update public.rental_bills
         set amount_paid = v_new_paid,
             status = v_new_status
       where id = v_bill.id
         and landlord_id = v_landlord_id;

      v_remaining := v_remaining - v_apply;
      v_alloc_summary := v_alloc_summary || jsonb_build_array(
        jsonb_build_object('bill_id', v_bill.id, 'amount', v_apply)
      );
    end loop;

    if v_remaining <> 0 then
      raise exception 'Payment allocation could not be completed cleanly' using errcode = '40001';
    end if;
  end if;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'PAYMENT_RECORDED',
    'payments',
    v_payment_id,
    jsonb_build_object(
      'tenant_id', p_tenant_id,
      'amount', p_amount,
      'method', p_method,
      'allocations', v_alloc_summary
    )
  );

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'amount', p_amount,
    'allocations', v_alloc_summary
  );
end;
$$;

-- ============================================================================
-- 7. Reverse a Payment Immutably (Append Negative Reversal + Restore Balances)
-- ============================================================================

create or replace function public.landlord_reverse_payment(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_reason text := trim(coalesce(p_reason, ''));
  v_tenant_id uuid;
  v_orig record;
  v_reversal_id uuid;
  v_landlord_tz text;
  v_reversal_date date;
  v_alloc record;
  v_new_paid numeric(12,2);
  v_local_today date;
  v_new_status public.bill_status;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_payment_id is null then
    raise exception 'Payment ID is required' using errcode = '22023';
  end if;

  if length(v_reason) = 0 or length(v_reason) > 500 then
    raise exception 'Reversal reason is required and must be 500 characters or fewer'
      using errcode = '22023';
  end if;

  -- Unlocked lookup to determine tenant_id for strict top-down lock order
  select p.tenant_id
    into v_tenant_id
    from public.payments p
   where p.id = p_payment_id
     and p.landlord_id = v_landlord_id;

  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;

  -- Lock order: tenants FOR SHARE -> rental_bills ORDER BY b.id ASC FOR UPDATE -> payments FOR UPDATE
  perform 1
    from public.tenants t
   where t.id = v_tenant_id
     and t.landlord_id = v_landlord_id
     for share;

  perform 1
    from public.rental_bills b
   where b.id in (
     select pa.bill_id
       from public.payment_allocations pa
      where pa.payment_id = p_payment_id
        and pa.landlord_id = v_landlord_id
   )
     and b.landlord_id = v_landlord_id
   order by b.id asc
   for update;

  select *
    into v_orig
    from public.payments p
   where p.id = p_payment_id
     and p.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;

  if v_orig.is_reversal then
    raise exception 'Reversal entries cannot be reversed' using errcode = '22023';
  end if;

  if exists (
    select 1
      from public.payments rev
     where rev.reverses_payment_id = v_orig.id
       and rev.landlord_id = v_landlord_id
  ) then
    raise exception 'Payment has already been reversed' using errcode = '22023';
  end if;

  select coalesce(tz.name, 'Asia/Manila')
    into v_landlord_tz
    from public.landlord_profiles lp
    left join pg_catalog.pg_timezone_names tz on tz.name = lp.timezone
   where lp.id = v_landlord_id;

  v_reversal_date := (now() at time zone coalesce(v_landlord_tz, 'Asia/Manila'))::date;

  insert into public.payments (
    landlord_id,
    tenant_id,
    amount,
    payment_date,
    method,
    reference_number,
    notes,
    is_reversal,
    reverses_payment_id,
    recorded_by
  )
  values (
    v_landlord_id,
    v_orig.tenant_id,
    -v_orig.amount,
    v_reversal_date,
    v_orig.method,
    v_orig.reference_number,
    v_reason,
    true,
    v_orig.id,
    v_uid
  )
  returning id into v_reversal_id;

  for v_alloc in
    select
      pa.bill_id,
      pa.amount_allocated,
      b.amount_due,
      b.amount_paid,
      b.due_date,
      coalesce(tz.name, 'Asia/Manila') as prop_tz
    from public.payment_allocations pa
    join public.rental_bills b
      on b.id = pa.bill_id
     and b.landlord_id = v_landlord_id
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = v_landlord_id
    left join pg_catalog.pg_timezone_names tz
      on tz.name = p.timezone
    where pa.payment_id = v_orig.id
      and pa.landlord_id = v_landlord_id
    order by pa.bill_id asc
  loop
    v_new_paid := v_alloc.amount_paid - v_alloc.amount_allocated;
    if v_new_paid < 0 then
      raise exception 'Bill paid total cannot become negative during reversal' using errcode = '22023';
    end if;

    insert into public.payment_allocations (
      landlord_id,
      tenant_id,
      payment_id,
      bill_id,
      amount_allocated
    )
    values (
      v_landlord_id,
      v_orig.tenant_id,
      v_reversal_id,
      v_alloc.bill_id,
      -v_alloc.amount_allocated
    );

    v_local_today := (now() at time zone v_alloc.prop_tz)::date;
    v_new_status := case
      when v_new_paid = v_alloc.amount_due then 'PAID'::public.bill_status
      when v_alloc.due_date < v_local_today then 'OVERDUE'::public.bill_status
      when v_new_paid > 0 then 'PARTIAL'::public.bill_status
      else 'UNPAID'::public.bill_status
    end;

    update public.rental_bills
       set amount_paid = v_new_paid,
           status = v_new_status
     where id = v_alloc.bill_id
       and landlord_id = v_landlord_id;
  end loop;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'PAYMENT_REVERSED',
    'payments',
    v_reversal_id,
    jsonb_build_object(
      'original_payment_id', v_orig.id,
      'tenant_id', v_orig.tenant_id,
      'amount', -v_orig.amount,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'reversal_payment_id', v_reversal_id,
    'reverses_payment_id', v_orig.id,
    'amount', -v_orig.amount
  );
end;
$$;

revoke all on function public.landlord_list_bills(uuid, uuid) from public, anon;
revoke all on function public.landlord_create_bill(uuid, date, date, date, numeric, numeric, text) from public, anon;
revoke all on function public.landlord_generate_monthly_bills(date, uuid) from public, anon;
revoke all on function public.landlord_void_bill(uuid, text) from public, anon;
revoke all on function public.landlord_list_payments(uuid) from public, anon;
revoke all on function public.landlord_record_payment(uuid, numeric, date, public.payment_method, text, text, jsonb) from public, anon;
revoke all on function public.landlord_reverse_payment(uuid, text) from public, anon;

grant execute on function public.landlord_list_bills(uuid, uuid) to authenticated;
grant execute on function public.landlord_create_bill(uuid, date, date, date, numeric, numeric, text) to authenticated;
grant execute on function public.landlord_generate_monthly_bills(date, uuid) to authenticated;
grant execute on function public.landlord_void_bill(uuid, text) to authenticated;
grant execute on function public.landlord_list_payments(uuid) to authenticated;
grant execute on function public.landlord_record_payment(uuid, numeric, date, public.payment_method, text, text, jsonb) to authenticated;
grant execute on function public.landlord_reverse_payment(uuid, text) to authenticated;
