-- BoardMate Phase 11: Expenses & Operational Reports RPCs
-- Security & Financial Invariants:
--   - Drops direct landlord INSERT/UPDATE policies and revokes INSERT, UPDATE grants on public.expenses
--   - All 4 RPCs use SECURITY DEFINER, SET search_path = '', and NEVER inspect current_user
--   - Zero client-supplied landlord_id; derived strictly from current_landlord_id() + active subscription
--   - Never hard-deletes expenses; soft-void via is_void = true with audit trail; voided expenses are immutable
--   - Private receipt_path strictly validated against landlord UUID prefix + safe filename characters
--   - Operational reports derive net collections from payment_allocations (automatically deducting reversals)

drop policy if exists "landlord_insert_expenses" on public.expenses;
drop policy if exists "landlord_update_expenses" on public.expenses;

revoke insert, update on table public.expenses from authenticated;

-- ============================================================================
-- 1. List Landlord Expenses
-- ============================================================================

create or replace function public.landlord_list_expenses(
  p_property_id uuid default null,
  p_start_date date default null,
  p_end_date date default null,
  p_include_void boolean default false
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

  if p_start_date is not null and p_end_date is not null and p_end_date < p_start_date then
    raise exception 'End date cannot be earlier than start date' using errcode = '22023';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', e.id,
        'property_id', e.property_id,
        'property_name', p.name,
        'category', e.category,
        'description', e.description,
        'amount', e.amount,
        'expense_date', e.expense_date,
        'receipt_path', e.receipt_path,
        'is_void', e.is_void,
        'created_at', e.created_at,
        'updated_at', e.updated_at
      )
      order by e.expense_date desc, e.created_at desc, e.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from public.expenses e
    left join public.properties p
      on p.id = e.property_id
     and p.landlord_id = v_landlord_id
   where e.landlord_id = v_landlord_id
     and (p_property_id is null or e.property_id = p_property_id)
     and (p_start_date is null or e.expense_date >= p_start_date)
     and (p_end_date is null or e.expense_date <= p_end_date)
     and (coalesce(p_include_void, false) or e.is_void = false);

  return v_rows;
end;
$$;

-- ============================================================================
-- 2. Create or Update Operating Expense (Validated & Audited)
-- ============================================================================

create or replace function public.landlord_save_expense(
  p_id uuid default null,
  p_property_id uuid default null,
  p_category text default '',
  p_description text default '',
  p_amount numeric default 0,
  p_expense_date date default null,
  p_receipt_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_category text := trim(coalesce(p_category, ''));
  v_description text := trim(coalesce(p_description, ''));
  v_receipt_path text := nullif(trim(coalesce(p_receipt_path, '')), '');
  v_existing record;
  v_result_id uuid;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if length(v_category) = 0 or length(v_category) > 80 then
    raise exception 'Expense category is required and must be 80 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_description) = 0 or length(v_description) > 500 then
    raise exception 'Expense description is required and must be 500 characters or fewer'
      using errcode = '22023';
  end if;

  if p_expense_date is null then
    raise exception 'Expense date is required' using errcode = '22023';
  end if;

  if p_amount is null
     or not (p_amount between 0.01 and 9999999999.99)
     or round(p_amount, 2) <> p_amount then
    raise exception 'Expense amount must be greater than 0 with at most 2 decimal places'
      using errcode = '22023';
  end if;

  if v_receipt_path is not null then
    if length(v_receipt_path) > 260
       or position('..' in v_receipt_path) > 0
       or left(v_receipt_path, length(v_landlord_id::text) + 1) <> (v_landlord_id::text || '/')
       or v_receipt_path !~ '^[0-9a-f-]{36}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$' then
      raise exception 'Invalid receipt storage path' using errcode = '22023';
    end if;
  end if;

  if p_property_id is not null then
    perform 1
      from public.properties p
     where p.id = p_property_id
       and p.landlord_id = v_landlord_id
       for share;

    if not found then
      raise exception 'Selected property is not available' using errcode = '22023';
    end if;
  end if;

  if p_id is null then
    insert into public.expenses (
      landlord_id,
      property_id,
      category,
      description,
      amount,
      expense_date,
      receipt_path,
      recorded_by,
      is_void
    )
    values (
      v_landlord_id,
      p_property_id,
      v_category,
      v_description,
      p_amount::numeric(12,2),
      p_expense_date,
      v_receipt_path,
      v_uid,
      false
    )
    returning id into v_result_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'EXPENSE_CREATED',
      'expenses',
      v_result_id,
      jsonb_build_object(
        'property_id', p_property_id,
        'category', v_category,
        'amount', p_amount::numeric(12,2),
        'expense_date', p_expense_date
      )
    );
  else
    select e.id, e.is_void
      into v_existing
      from public.expenses e
     where e.id = p_id
       and e.landlord_id = v_landlord_id
       for update;

    if not found then
      raise exception 'Expense not found' using errcode = 'P0002';
    end if;

    if v_existing.is_void then
      raise exception 'Voided expenses cannot be edited' using errcode = '22023';
    end if;

    update public.expenses
       set property_id = p_property_id,
           category = v_category,
           description = v_description,
           amount = p_amount::numeric(12,2),
           expense_date = p_expense_date,
           receipt_path = v_receipt_path
     where id = p_id
       and landlord_id = v_landlord_id;

    v_result_id := p_id;

    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'EXPENSE_UPDATED',
      'expenses',
      v_result_id,
      jsonb_build_object(
        'property_id', p_property_id,
        'category', v_category,
        'amount', p_amount::numeric(12,2),
        'expense_date', p_expense_date
      )
    );
  end if;

  return jsonb_build_object('id', v_result_id);
end;
$$;

-- ============================================================================
-- 3. Soft-Void Operating Expense (Never Hard-Deletes; Idempotent)
-- ============================================================================

create or replace function public.landlord_void_expense(
  p_expense_id uuid,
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
  v_existing record;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_expense_id is null then
    raise exception 'Expense ID is required' using errcode = '22023';
  end if;

  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Reason must be 500 characters or fewer' using errcode = '22023';
  end if;

  select e.id, e.is_void, e.amount, e.category
    into v_existing
    from public.expenses e
   where e.id = p_expense_id
     and e.landlord_id = v_landlord_id
     for update;

  if not found then
    raise exception 'Expense not found' using errcode = 'P0002';
  end if;

  if v_existing.is_void then
    return jsonb_build_object('id', p_expense_id, 'is_void', true);
  end if;

  update public.expenses
     set is_void = true
   where id = p_expense_id
     and landlord_id = v_landlord_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'EXPENSE_VOIDED',
    'expenses',
    p_expense_id,
    jsonb_build_object(
      'category', v_existing.category,
      'amount', v_existing.amount,
      'reason', v_reason
    )
  );

  return jsonb_build_object('id', p_expense_id, 'is_void', true);
end;
$$;

-- ============================================================================
-- 4. Landlord Operational & Financial Report (Collections, Occupancy, Net Income)
-- ============================================================================

create or replace function public.landlord_get_operational_report(
  p_start_date date,
  p_end_date date,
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
  v_financial_summary jsonb;
  v_occupancy_summary jsonb;
  v_monthly_trend jsonb;
  v_expenses_by_category jsonb;
  v_property_breakdown jsonb;
  v_outstanding_tenants jsonb;
begin
  if v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_start_date is null or p_end_date is null then
    raise exception 'Start date and end date are required' using errcode = '22023';
  end if;

  if p_end_date < p_start_date then
    raise exception 'End date cannot be earlier than start date' using errcode = '22023';
  end if;

  if (p_end_date - p_start_date) > 1830 then
    raise exception 'Report date range cannot exceed 5 years' using errcode = '22023';
  end if;

  if p_property_id is not null and not exists (
    select 1
      from public.properties p
     where p.id = p_property_id
       and p.landlord_id = v_landlord_id
  ) then
    raise exception 'Selected property is not available' using errcode = '22023';
  end if;

  -- Financial summary (windowed billed/collected/expenses + live outstanding/overdue)
  with billed as (
    select coalesce(sum(b.amount_due), 0) as total_billed
      from public.rental_bills b
     where b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       and b.due_date between p_start_date and p_end_date
       and (p_property_id is null or b.property_id = p_property_id)
  ),
  collected as (
    select coalesce(sum(pa.amount_allocated), 0) as total_collected
      from public.payment_allocations pa
      join public.payments pay
        on pay.id = pa.payment_id
       and pay.landlord_id = v_landlord_id
      join public.rental_bills b
        on b.id = pa.bill_id
       and b.landlord_id = v_landlord_id
     where pa.landlord_id = v_landlord_id
       and pay.payment_date between p_start_date and p_end_date
       and (p_property_id is null or b.property_id = p_property_id)
  ),
  exp as (
    select
      coalesce(sum(e.amount), 0) as total_expenses,
      coalesce(sum(e.amount) filter (where e.property_id is null), 0) as general_expenses
      from public.expenses e
     where e.landlord_id = v_landlord_id
       and e.is_void = false
       and e.expense_date between p_start_date and p_end_date
       and (p_property_id is null or e.property_id = p_property_id)
  ),
  open_bal as (
    select
      coalesce(sum(b.balance), 0) as outstanding_balance,
      coalesce(
        sum(b.balance) filter (
          where b.due_date < (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date
        ),
        0
      ) as overdue_balance
      from public.rental_bills b
      join public.properties p
        on p.id = b.property_id
       and p.landlord_id = v_landlord_id
      left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
     where b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       and b.balance > 0
       and (p_property_id is null or b.property_id = p_property_id)
  )
  select jsonb_build_object(
    'rent_billed', billed.total_billed,
    'rent_collected', collected.total_collected,
    'total_expenses', exp.total_expenses,
    'general_expenses', case when p_property_id is null then exp.general_expenses else 0 end,
    'net_income', collected.total_collected - exp.total_expenses,
    'collection_rate_pct', case
      when billed.total_billed > 0
        then greatest(0, round((collected.total_collected / billed.total_billed) * 100, 1))
      else 0
    end,
    'outstanding_balance', open_bal.outstanding_balance,
    'overdue_balance', open_bal.overdue_balance
  )
    into v_financial_summary
    from billed, collected, exp, open_bal;

  -- Live occupancy summary across active properties & active rooms
  with room_occ as (
    select
      r.id,
      r.capacity,
      r.is_under_maintenance,
      count(t.id)::integer as active_count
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
      and (p_property_id is null or r.property_id = p_property_id)
    group by r.id, r.capacity, r.is_under_maintenance
  )
  select jsonb_build_object(
    'total_rooms', count(*)::integer,
    'occupied_rooms', count(*) filter (where not ro.is_under_maintenance and ro.active_count > 0)::integer,
    'available_rooms', count(*) filter (where not ro.is_under_maintenance and ro.active_count = 0)::integer,
    'full_rooms', count(*) filter (where not ro.is_under_maintenance and ro.active_count >= ro.capacity)::integer,
    'maintenance_rooms', count(*) filter (where ro.is_under_maintenance)::integer,
    'total_capacity', coalesce(sum(ro.capacity) filter (where not ro.is_under_maintenance), 0)::integer,
    'active_tenants', coalesce(sum(ro.active_count), 0)::integer,
    'occupancy_rate_pct', case
      when coalesce(sum(ro.capacity) filter (where not ro.is_under_maintenance), 0) > 0
        then round(
          (coalesce(sum(ro.active_count), 0)::numeric /
            sum(ro.capacity) filter (where not ro.is_under_maintenance)) * 100,
          1
        )
      else 0
    end
  )
    into v_occupancy_summary
    from room_occ ro;

  -- Month-by-month trend over [p_start_date, p_end_date] using explicit timestamp casts
  with months as (
    select gs::date as month_start
      from generate_series(
        date_trunc('month', p_start_date::timestamp),
        date_trunc('month', p_end_date::timestamp),
        interval '1 month'
      ) gs
  ),
  m_billed as (
    select date_trunc('month', b.due_date::timestamp)::date as month_start, sum(b.amount_due) as amt
      from public.rental_bills b
     where b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       and b.due_date between p_start_date and p_end_date
       and (p_property_id is null or b.property_id = p_property_id)
     group by 1
  ),
  m_collected as (
    select date_trunc('month', pay.payment_date::timestamp)::date as month_start, sum(pa.amount_allocated) as amt
      from public.payment_allocations pa
      join public.payments pay
        on pay.id = pa.payment_id
       and pay.landlord_id = v_landlord_id
      join public.rental_bills b
        on b.id = pa.bill_id
       and b.landlord_id = v_landlord_id
     where pa.landlord_id = v_landlord_id
       and pay.payment_date between p_start_date and p_end_date
       and (p_property_id is null or b.property_id = p_property_id)
     group by 1
  ),
  m_expenses as (
    select date_trunc('month', e.expense_date::timestamp)::date as month_start, sum(e.amount) as amt
      from public.expenses e
     where e.landlord_id = v_landlord_id
       and e.is_void = false
       and e.expense_date between p_start_date and p_end_date
       and (p_property_id is null or e.property_id = p_property_id)
     group by 1
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month', to_char(m.month_start, 'YYYY-MM'),
        'rent_billed', coalesce(mb.amt, 0),
        'rent_collected', coalesce(mc.amt, 0),
        'expenses', coalesce(me.amt, 0),
        'net_income', coalesce(mc.amt, 0) - coalesce(me.amt, 0)
      )
      order by m.month_start asc
    ),
    '[]'::jsonb
  )
    into v_monthly_trend
    from months m
    left join m_billed mb on mb.month_start = m.month_start
    left join m_collected mc on mc.month_start = m.month_start
    left join m_expenses me on me.month_start = m.month_start;

  -- Expenses grouped case-insensitively by category
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category', cat.category,
        'count', cat.cnt,
        'total_amount', cat.total_amount
      )
      order by cat.total_amount desc, cat.category asc
    ),
    '[]'::jsonb
  )
    into v_expenses_by_category
    from (
      select
        min(e.category) as category,
        count(*)::integer as cnt,
        sum(e.amount) as total_amount
      from public.expenses e
      where e.landlord_id = v_landlord_id
        and e.is_void = false
        and e.expense_date between p_start_date and p_end_date
        and (p_property_id is null or e.property_id = p_property_id)
      group by lower(e.category)
    ) cat;

  -- Property performance breakdown (per-room aggregation first to avoid capacity multiplication)
  with prop_room_occ as (
    select
      r.id,
      r.property_id,
      r.capacity,
      r.is_under_maintenance,
      count(t.id)::integer as active_count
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
    group by r.id, r.property_id, r.capacity, r.is_under_maintenance
  ),
  prop_occ as (
    select
      pro.property_id,
      coalesce(sum(pro.capacity) filter (where not pro.is_under_maintenance), 0)::integer as total_capacity,
      coalesce(sum(pro.active_count), 0)::integer as active_tenants
    from prop_room_occ pro
    group by pro.property_id
  ),
  prop_billed as (
    select b.property_id, sum(b.amount_due) as amt
      from public.rental_bills b
     where b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       and b.due_date between p_start_date and p_end_date
     group by b.property_id
  ),
  prop_collected as (
    select b.property_id, sum(pa.amount_allocated) as amt
      from public.payment_allocations pa
      join public.payments pay
        on pay.id = pa.payment_id
       and pay.landlord_id = v_landlord_id
      join public.rental_bills b
        on b.id = pa.bill_id
       and b.landlord_id = v_landlord_id
     where pa.landlord_id = v_landlord_id
       and pay.payment_date between p_start_date and p_end_date
     group by b.property_id
  ),
  prop_open as (
    select b.property_id, sum(b.balance) as amt
      from public.rental_bills b
     where b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       and b.balance > 0
     group by b.property_id
  ),
  prop_exp as (
    select e.property_id, sum(e.amount) as amt
      from public.expenses e
     where e.landlord_id = v_landlord_id
       and e.is_void = false
       and e.property_id is not null
       and e.expense_date between p_start_date and p_end_date
     group by e.property_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'property_id', p.id,
        'property_name', p.name,
        'active_tenants', coalesce(po.active_tenants, 0),
        'total_capacity', coalesce(po.total_capacity, 0),
        'rent_billed', coalesce(pb.amt, 0),
        'rent_collected', coalesce(pc.amt, 0),
        'outstanding_balance', coalesce(popen.amt, 0),
        'expenses', coalesce(pe.amt, 0),
        'net_income', coalesce(pc.amt, 0) - coalesce(pe.amt, 0)
      )
      order by p.name asc
    ),
    '[]'::jsonb
  )
    into v_property_breakdown
    from public.properties p
    left join prop_occ po on po.property_id = p.id
    left join prop_billed pb on pb.property_id = p.id
    left join prop_collected pc on pc.property_id = p.id
    left join prop_open popen on popen.property_id = p.id
    left join prop_exp pe on pe.property_id = p.id
   where p.landlord_id = v_landlord_id
     and (p_property_id is null or p.id = p_property_id);

  -- Top 25 tenants with outstanding balance
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'tenant_id', ot.tenant_id,
        'full_name', ot.full_name,
        'property_name', ot.property_name,
        'room_number', ot.room_number,
        'open_bills', ot.open_bills,
        'overdue_bills', ot.overdue_bills,
        'outstanding_balance', ot.outstanding_balance
      )
      order by ot.outstanding_balance desc, ot.full_name asc
    ),
    '[]'::jsonb
  )
    into v_outstanding_tenants
    from (
      select
        t.id as tenant_id,
        t.full_name,
        cur_p.name as property_name,
        r.room_number,
        count(b.id)::integer as open_bills,
        count(b.id) filter (
          where b.due_date < (now() at time zone coalesce(tz.name, 'Asia/Manila'))::date
        )::integer as overdue_bills,
        sum(b.balance) as outstanding_balance
      from public.rental_bills b
      join public.tenants t
        on t.id = b.tenant_id
       and t.landlord_id = v_landlord_id
      join public.properties cur_p
        on cur_p.id = t.property_id
       and cur_p.landlord_id = v_landlord_id
      join public.properties bill_p
        on bill_p.id = b.property_id
       and bill_p.landlord_id = v_landlord_id
      left join public.rooms r
        on r.id = t.room_id
       and r.landlord_id = v_landlord_id
      left join pg_catalog.pg_timezone_names tz on tz.name = bill_p.timezone
      where b.landlord_id = v_landlord_id
        and b.status <> 'VOID'
        and b.balance > 0
        and (p_property_id is null or b.property_id = p_property_id)
      group by t.id, t.full_name, cur_p.name, r.room_number
      order by sum(b.balance) desc, t.full_name asc
      limit 25
    ) ot;

  return jsonb_build_object(
    'financial_summary', v_financial_summary,
    'occupancy_summary', v_occupancy_summary,
    'monthly_trend', v_monthly_trend,
    'expenses_by_category', v_expenses_by_category,
    'property_breakdown', v_property_breakdown,
    'outstanding_tenants', v_outstanding_tenants
  );
end;
$$;

-- ============================================================================
-- 5. Permissions & Optional Private Expense Receipts Storage Bucket + Policies
-- ============================================================================

revoke all on function public.landlord_list_expenses(uuid, date, date, boolean) from public, anon;
revoke all on function public.landlord_save_expense(uuid, uuid, text, text, numeric, date, text) from public, anon;
revoke all on function public.landlord_void_expense(uuid, text) from public, anon;
revoke all on function public.landlord_get_operational_report(date, date, uuid) from public, anon;

grant execute on function public.landlord_list_expenses(uuid, date, date, boolean) to authenticated;
grant execute on function public.landlord_save_expense(uuid, uuid, text, text, numeric, date, text) to authenticated;
grant execute on function public.landlord_void_expense(uuid, text) to authenticated;
grant execute on function public.landlord_get_operational_report(date, date, uuid) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    begin
      insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values (
        'expense-receipts',
        'expense-receipts',
        false,
        5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
      )
      on conflict (id) do update set
        public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

      drop policy if exists "landlord_select_own_receipts" on storage.objects;
      create policy "landlord_select_own_receipts"
        on storage.objects for select to authenticated
        using (
          bucket_id = 'expense-receipts'
          and array_length(storage.foldername(name), 1) = 1
          and position('..' in name) = 0
          and name ~ '^[0-9a-f-]{36}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$'
          and (storage.foldername(name))[1] = (select public.current_landlord_id())::text
          and (select public.current_landlord_has_active_subscription())
        );

      drop policy if exists "landlord_insert_own_receipts" on storage.objects;
      create policy "landlord_insert_own_receipts"
        on storage.objects for insert to authenticated
        with check (
          bucket_id = 'expense-receipts'
          and array_length(storage.foldername(name), 1) = 1
          and position('..' in name) = 0
          and name ~ '^[0-9a-f-]{36}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$'
          and (storage.foldername(name))[1] = (select public.current_landlord_id())::text
          and (select public.current_landlord_has_active_subscription())
        );
    exception
      when insufficient_privilege or undefined_table or invalid_schema_name then
        raise notice 'Skipping optional storage bucket setup: %', sqlerrm;
    end;
  end if;
end;
$$;
