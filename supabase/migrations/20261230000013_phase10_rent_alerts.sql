-- BoardMate Phase 10: Rent Alert & Reminder Engine (Idempotent, Timezone-Aware)
-- Security & Reliability Invariants:
--   - Drops direct INSERT/UPDATE policies and revokes INSERT, UPDATE grants on public.notifications
--   - All 6 RPCs use SECURITY DEFINER, SET search_path = '', and NEVER inspect current_user
--   - run_daily_rent_reminders() is restricted strictly to service_role / postgres (pg_cron)
--   - Idempotency keys + ON CONFLICT (idempotency_key) DO NOTHING guarantee zero duplicate reminders
--   - Active landlord + active subscription + active property + active tenant gating prevents stale alerts
--   - Tenants read SENT notifications only; mark-as-read is blocked in read-only / past-tenancy mode

drop policy if exists "landlord_insert_manual_notifications" on public.notifications;
drop policy if exists "tenant_mark_own_notifications_read" on public.notifications;

revoke insert, update on table public.notifications from authenticated;

-- ============================================================================
-- 1. Global Scheduled Rent Reminder Engine (service_role / pg_cron ONLY)
-- ============================================================================

create or replace function public.run_daily_rent_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_rec record;
  v_days_diff integer;
  v_notif_type public.notification_type;
  v_idem_key text;
  v_title text;
  v_message text;
  v_inserted_id uuid;
  v_upcoming_5d integer := 0;
  v_due_today integer := 0;
  v_overdue_daily integer := 0;
  v_marked_overdue integer := 0;
begin
  -- Step 1: Mark past-due open bills as OVERDUE without blocking active payments
  with due_to_mark as (
    select b.id
      from public.rental_bills b
      join public.properties p
        on p.id = b.property_id
       and p.landlord_id = b.landlord_id
       and p.is_active = true
      join public.landlord_profiles lp on lp.id = b.landlord_id
      join public.users lu on lu.id = lp.user_id
      join public.subscriptions s on s.landlord_id = b.landlord_id
      left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
     where b.status in ('UNPAID', 'PARTIAL')
       and b.balance > 0
       and b.due_date < (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date
       and lu.role = 'LANDLORD'
       and lu.account_status = 'ACTIVE'
       and (
         (s.status = 'TRIAL' and v_now < s.trial_ends_at)
         or (s.status = 'ACTIVE' and (s.current_period_ends_at is null or v_now < s.current_period_ends_at))
       )
     order by b.id asc
     for update of b skip locked
  )
  update public.rental_bills rb
     set status = 'OVERDUE'
    from due_to_mark dm
   where rb.id = dm.id;

  get diagnostics v_marked_overdue = row_count;

  -- Step 2: Emit idempotent 5-day upcoming, due-today, and daily overdue reminders
  for v_rec in
    select
      b.id as bill_id,
      b.landlord_id,
      b.tenant_id,
      b.due_date,
      b.balance,
      p.name as property_name,
      r.room_number,
      (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date as local_today
    from public.rental_bills b
    join public.tenants t
      on t.id = b.tenant_id
     and t.landlord_id = b.landlord_id
     and t.status = 'ACTIVE'
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = b.landlord_id
     and p.is_active = true
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = b.landlord_id
    join public.landlord_profiles lp on lp.id = b.landlord_id
    join public.users lu on lu.id = lp.user_id
    join public.subscriptions s on s.landlord_id = b.landlord_id
    left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
    where b.status <> 'VOID'
      and b.balance > 0
      and (
        b.due_date <= (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date
        or b.due_date = ((v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date + 5)
      )
      and lu.role = 'LANDLORD'
      and lu.account_status = 'ACTIVE'
      and (
        (s.status = 'TRIAL' and v_now < s.trial_ends_at)
        or (s.status = 'ACTIVE' and (s.current_period_ends_at is null or v_now < s.current_period_ends_at))
      )
    order by b.id asc
    for share of b, t skip locked
  loop
    v_days_diff := (v_rec.due_date - v_rec.local_today)::integer;

    if v_days_diff = 5 then
      v_notif_type := 'UPCOMING_5D';
      v_idem_key := 'UPCOMING_5D:' || v_rec.bill_id::text || ':' || to_char(v_rec.due_date, 'YYYY-MM-DD');
      v_title := 'Rent Due in 5 Days';
      v_message := format(
        'Reminder: Your rent balance of PHP %s for %s (Room %s) is due on %s.',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    elsif v_days_diff = 0 then
      v_notif_type := 'DUE_TODAY';
      v_idem_key := 'DUE_TODAY:' || v_rec.bill_id::text || ':' || to_char(v_rec.due_date, 'YYYY-MM-DD');
      v_title := 'Rent Due Today';
      v_message := format(
        'Your rent balance of PHP %s for %s (Room %s) is due today (%s).',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    elsif v_days_diff < 0 then
      v_notif_type := 'OVERDUE_DAILY';
      v_idem_key := 'OVERDUE_DAILY:' || v_rec.bill_id::text || ':' || to_char(v_rec.local_today, 'YYYY-MM-DD');
      v_title := 'Rent Payment Overdue';
      v_message := format(
        'Your rent balance of PHP %s for %s (Room %s) is %s %s overdue (due %s).',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        abs(v_days_diff),
        case when abs(v_days_diff) = 1 then 'day' else 'days' end,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    else
      continue;
    end if;

    v_inserted_id := null;
    insert into public.notifications (
      landlord_id,
      tenant_id,
      bill_id,
      type,
      title,
      message,
      idempotency_key,
      scheduled_for,
      sent_at,
      status,
      created_by
    )
    values (
      v_rec.landlord_id,
      v_rec.tenant_id,
      v_rec.bill_id,
      v_notif_type,
      v_title,
      v_message,
      v_idem_key,
      v_now,
      v_now,
      'SENT',
      null
    )
    on conflict (idempotency_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      if v_notif_type = 'UPCOMING_5D' then
        v_upcoming_5d := v_upcoming_5d + 1;
      elsif v_notif_type = 'DUE_TODAY' then
        v_due_today := v_due_today + 1;
      else
        v_overdue_daily := v_overdue_daily + 1;
      end if;
    end if;
  end loop;

  if (v_upcoming_5d + v_due_today + v_overdue_daily + v_marked_overdue) > 0 then
    perform public.write_audit_log(
      null,
      null,
      null,
      'RENT_REMINDERS_JOB_RUN',
      'notifications',
      null,
      jsonb_build_object(
        'upcoming_5d_sent', v_upcoming_5d,
        'due_today_sent', v_due_today,
        'overdue_daily_sent', v_overdue_daily,
        'bills_marked_overdue', v_marked_overdue
      )
    );
  end if;

  return jsonb_build_object(
    'upcoming_5d_sent', v_upcoming_5d,
    'due_today_sent', v_due_today,
    'overdue_daily_sent', v_overdue_daily,
    'bills_marked_overdue', v_marked_overdue,
    'ran_at', v_now
  );
end;
$$;

-- ============================================================================
-- 2. Landlord On-Demand Reminder Sweep (Scoped Strictly to Own Portfolio)
-- ============================================================================

create or replace function public.landlord_run_due_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_now timestamptz := now();
  v_rec record;
  v_days_diff integer;
  v_notif_type public.notification_type;
  v_idem_key text;
  v_title text;
  v_message text;
  v_inserted_id uuid;
  v_upcoming_5d integer := 0;
  v_due_today integer := 0;
  v_overdue_daily integer := 0;
  v_marked_overdue integer := 0;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  with due_to_mark as (
    select b.id
      from public.rental_bills b
      join public.properties p
        on p.id = b.property_id
       and p.landlord_id = v_landlord_id
       and p.is_active = true
      left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
     where b.landlord_id = v_landlord_id
       and b.status in ('UNPAID', 'PARTIAL')
       and b.balance > 0
       and b.due_date < (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date
     order by b.id asc
     for update of b skip locked
  )
  update public.rental_bills rb
     set status = 'OVERDUE'
    from due_to_mark dm
   where rb.id = dm.id;

  get diagnostics v_marked_overdue = row_count;

  for v_rec in
    select
      b.id as bill_id,
      b.tenant_id,
      b.due_date,
      b.balance,
      p.name as property_name,
      r.room_number,
      (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date as local_today
    from public.rental_bills b
    join public.tenants t
      on t.id = b.tenant_id
     and t.landlord_id = v_landlord_id
     and t.status = 'ACTIVE'
    join public.properties p
      on p.id = b.property_id
     and p.landlord_id = v_landlord_id
     and p.is_active = true
    join public.rooms r
      on r.id = b.room_id
     and r.landlord_id = v_landlord_id
    left join pg_catalog.pg_timezone_names tz on tz.name = p.timezone
    where b.landlord_id = v_landlord_id
      and b.status <> 'VOID'
      and b.balance > 0
      and (
        b.due_date <= (v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date
        or b.due_date = ((v_now at time zone coalesce(tz.name, 'Asia/Manila'))::date + 5)
      )
    order by b.id asc
    for share of b, t skip locked
  loop
    v_days_diff := (v_rec.due_date - v_rec.local_today)::integer;

    if v_days_diff = 5 then
      v_notif_type := 'UPCOMING_5D';
      v_idem_key := 'UPCOMING_5D:' || v_rec.bill_id::text || ':' || to_char(v_rec.due_date, 'YYYY-MM-DD');
      v_title := 'Rent Due in 5 Days';
      v_message := format(
        'Reminder: Your rent balance of PHP %s for %s (Room %s) is due on %s.',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    elsif v_days_diff = 0 then
      v_notif_type := 'DUE_TODAY';
      v_idem_key := 'DUE_TODAY:' || v_rec.bill_id::text || ':' || to_char(v_rec.due_date, 'YYYY-MM-DD');
      v_title := 'Rent Due Today';
      v_message := format(
        'Your rent balance of PHP %s for %s (Room %s) is due today (%s).',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    elsif v_days_diff < 0 then
      v_notif_type := 'OVERDUE_DAILY';
      v_idem_key := 'OVERDUE_DAILY:' || v_rec.bill_id::text || ':' || to_char(v_rec.local_today, 'YYYY-MM-DD');
      v_title := 'Rent Payment Overdue';
      v_message := format(
        'Your rent balance of PHP %s for %s (Room %s) is %s %s overdue (due %s).',
        to_char(v_rec.balance, 'FM999,999,990.00'),
        v_rec.property_name,
        v_rec.room_number,
        abs(v_days_diff),
        case when abs(v_days_diff) = 1 then 'day' else 'days' end,
        to_char(v_rec.due_date, 'YYYY-MM-DD')
      );
    else
      continue;
    end if;

    v_inserted_id := null;
    insert into public.notifications (
      landlord_id,
      tenant_id,
      bill_id,
      type,
      title,
      message,
      idempotency_key,
      scheduled_for,
      sent_at,
      status,
      created_by
    )
    values (
      v_landlord_id,
      v_rec.tenant_id,
      v_rec.bill_id,
      v_notif_type,
      v_title,
      v_message,
      v_idem_key,
      v_now,
      v_now,
      'SENT',
      v_uid
    )
    on conflict (idempotency_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      if v_notif_type = 'UPCOMING_5D' then
        v_upcoming_5d := v_upcoming_5d + 1;
      elsif v_notif_type = 'DUE_TODAY' then
        v_due_today := v_due_today + 1;
      else
        v_overdue_daily := v_overdue_daily + 1;
      end if;
    end if;
  end loop;

  if (v_upcoming_5d + v_due_today + v_overdue_daily + v_marked_overdue) > 0 then
    perform public.write_audit_log(
      v_uid,
      'LANDLORD',
      v_landlord_id,
      'LANDLORD_REMINDER_SWEEP_RUN',
      'notifications',
      null,
      jsonb_build_object(
        'upcoming_5d_sent', v_upcoming_5d,
        'due_today_sent', v_due_today,
        'overdue_daily_sent', v_overdue_daily,
        'bills_marked_overdue', v_marked_overdue
      )
    );
  end if;

  return jsonb_build_object(
    'upcoming_5d_sent', v_upcoming_5d,
    'due_today_sent', v_due_today,
    'overdue_daily_sent', v_overdue_daily,
    'bills_marked_overdue', v_marked_overdue
  );
end;
$$;

-- ============================================================================
-- 3. List Landlord Notifications Log
-- ============================================================================

create or replace function public.landlord_list_notifications(
  p_tenant_id uuid default null,
  p_type public.notification_type default null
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', row_data.id,
        'tenant_id', row_data.tenant_id,
        'tenant_name', row_data.tenant_name,
        'property_name', row_data.property_name,
        'room_number', row_data.room_number,
        'bill_id', row_data.bill_id,
        'bill_due_date', row_data.bill_due_date,
        'bill_balance', row_data.bill_balance,
        'type', row_data.type,
        'title', row_data.title,
        'message', row_data.message,
        'status', row_data.status,
        'sent_at', row_data.sent_at,
        'read_at', row_data.read_at,
        'created_at', row_data.created_at
      )
      order by row_data.sent_at desc, row_data.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from (
      select
        n.id,
        n.tenant_id,
        t.full_name as tenant_name,
        p.name as property_name,
        r.room_number,
        n.bill_id,
        b.due_date as bill_due_date,
        case when b.status = 'VOID' then null else b.balance end as bill_balance,
        n.type,
        n.title,
        n.message,
        n.status,
        n.sent_at,
        n.read_at,
        n.created_at
      from public.notifications n
      join public.tenants t
        on t.id = n.tenant_id
       and t.landlord_id = v_landlord_id
      join public.properties p
        on p.id = t.property_id
       and p.landlord_id = v_landlord_id
      left join public.rental_bills b
        on b.id = n.bill_id
       and b.landlord_id = v_landlord_id
      left join public.rooms r
        on r.id = coalesce(b.room_id, t.room_id)
       and r.landlord_id = v_landlord_id
      where n.landlord_id = v_landlord_id
        and (p_tenant_id is null or n.tenant_id = p_tenant_id)
        and (p_type is null or n.type = p_type)
      order by n.sent_at desc, n.id desc
      limit 200
    ) row_data;

  return v_rows;
end;
$$;

-- ============================================================================
-- 4. Send One-Way Manual Landlord Rent Alert
-- ============================================================================

create or replace function public.landlord_send_manual_alert(
  p_tenant_id uuid,
  p_title text,
  p_message text,
  p_bill_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_landlord_id uuid := public.current_landlord_id();
  v_title text := trim(coalesce(p_title, ''));
  v_message text := trim(coalesce(p_message, ''));
  v_now timestamptz := now();
  v_notif_id uuid;
begin
  if v_uid is null or v_landlord_id is null or not public.current_landlord_has_active_subscription() then
    raise exception 'Active landlord subscription required' using errcode = '42501';
  end if;

  if p_tenant_id is null then
    raise exception 'Tenant is required' using errcode = '22023';
  end if;

  if length(v_title) = 0 or length(v_title) > 120 then
    raise exception 'Alert title is required and must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if length(v_message) = 0 or length(v_message) > 1000 then
    raise exception 'Alert message is required and must be 1000 characters or fewer'
      using errcode = '22023';
  end if;

  perform 1
    from public.tenants t
    join public.properties p
      on p.id = t.property_id
     and p.landlord_id = v_landlord_id
     and p.is_active = true
   where t.id = p_tenant_id
     and t.landlord_id = v_landlord_id
     and t.status = 'ACTIVE'
     for share of t;

  if not found then
    raise exception 'Manual alerts can only be sent to active tenants' using errcode = '22023';
  end if;

  if p_bill_id is not null then
    perform 1
      from public.rental_bills b
     where b.id = p_bill_id
       and b.tenant_id = p_tenant_id
       and b.landlord_id = v_landlord_id
       and b.status <> 'VOID'
       for share;

    if not found then
      raise exception 'Selected bill is invalid or voided' using errcode = '22023';
    end if;
  end if;

  insert into public.notifications (
    landlord_id,
    tenant_id,
    bill_id,
    type,
    title,
    message,
    idempotency_key,
    scheduled_for,
    sent_at,
    status,
    created_by
  )
  values (
    v_landlord_id,
    p_tenant_id,
    p_bill_id,
    'MANUAL_ALERT',
    v_title,
    v_message,
    null,
    v_now,
    v_now,
    'SENT',
    v_uid
  )
  returning id into v_notif_id;

  perform public.write_audit_log(
    v_uid,
    'LANDLORD',
    v_landlord_id,
    'MANUAL_RENT_ALERT_SENT',
    'notifications',
    v_notif_id,
    jsonb_build_object(
      'tenant_id', p_tenant_id,
      'bill_id', p_bill_id
    )
  );

  return jsonb_build_object('id', v_notif_id);
end;
$$;

-- ============================================================================
-- 5. List Tenant Own Notifications (SENT Only; Current & Historical)
-- ============================================================================

create or replace function public.tenant_list_notifications()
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', row_data.id,
        'property_name', row_data.property_name,
        'bill_id', row_data.bill_id,
        'bill_due_date', row_data.bill_due_date,
        'bill_balance', row_data.bill_balance,
        'type', row_data.type,
        'title', row_data.title,
        'message', row_data.message,
        'sent_at', row_data.sent_at,
        'read_at', row_data.read_at,
        'created_at', row_data.created_at
      )
      order by row_data.sent_at desc, row_data.id desc
    ),
    '[]'::jsonb
  )
    into v_rows
    from (
      select
        n.id,
        p.name as property_name,
        n.bill_id,
        b.due_date as bill_due_date,
        case when b.status = 'VOID' then null else b.balance end as bill_balance,
        n.type,
        n.title,
        n.message,
        n.sent_at,
        n.read_at,
        n.created_at
      from public.tenants t
      join public.properties p
        on p.id = t.property_id
       and p.landlord_id = t.landlord_id
      join public.notifications n
        on n.tenant_id = t.id
       and n.landlord_id = t.landlord_id
       and n.status = 'SENT'
      left join public.rental_bills b
        on b.id = n.bill_id
       and b.tenant_id = t.id
       and b.landlord_id = t.landlord_id
      where t.user_id = v_uid
      order by n.sent_at desc, n.id desc
      limit 200
    ) row_data;

  return v_rows;
end;
$$;

-- ============================================================================
-- 6. Mark Tenant Notifications as Read (Single or All; Gated by Read-Only Mode)
-- ============================================================================

create or replace function public.tenant_mark_notifications_read(
  p_notification_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_active_tenant_id uuid;
  v_updated integer := 0;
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

  v_active_tenant_id := public.current_active_tenant_id();
  if v_active_tenant_id is null or not public.current_tenant_landlord_has_active_subscription() then
    raise exception 'Notification updates are unavailable while in read-only mode'
      using errcode = '42501';
  end if;

  perform 1
    from public.tenants t
   where t.id = v_active_tenant_id
     and t.user_id = v_uid
     and t.status = 'ACTIVE'
     for share;

  if not found or not public.current_tenant_landlord_has_active_subscription() then
    raise exception 'Notification updates are unavailable while in read-only mode'
      using errcode = '42501';
  end if;

  update public.notifications n
     set read_at = now()
   where n.tenant_id in (select public.current_user_tenant_ids())
     and n.status = 'SENT'
     and n.read_at is null
     and (p_notification_id is null or n.id = p_notification_id);

  get diagnostics v_updated = row_count;

  return jsonb_build_object('updated_count', v_updated);
end;
$$;

-- ============================================================================
-- 7. Permissions & Optional pg_cron Hourly Registration
-- ============================================================================

revoke all on function public.run_daily_rent_reminders() from public, anon, authenticated;
grant execute on function public.run_daily_rent_reminders() to service_role;

revoke all on function public.landlord_run_due_reminders() from public, anon;
revoke all on function public.landlord_list_notifications(uuid, public.notification_type) from public, anon;
revoke all on function public.landlord_send_manual_alert(uuid, text, text, uuid) from public, anon;
revoke all on function public.tenant_list_notifications() from public, anon;
revoke all on function public.tenant_mark_notifications_read(uuid) from public, anon;

grant execute on function public.landlord_run_due_reminders() to authenticated;
grant execute on function public.landlord_list_notifications(uuid, public.notification_type) to authenticated;
grant execute on function public.landlord_send_manual_alert(uuid, text, text, uuid) to authenticated;
grant execute on function public.tenant_list_notifications() to authenticated;
grant execute on function public.tenant_mark_notifications_read(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      if not exists (
        select 1 from cron.job where jobname = 'boardmate-daily-rent-reminders'
      ) then
        perform cron.schedule(
          'boardmate-daily-rent-reminders',
          '0 * * * *',
          'select public.run_daily_rent_reminders();'
        );
      end if;
    exception
      when insufficient_privilege or invalid_schema_name or undefined_table or undefined_function then
        raise notice 'Skipping optional pg_cron registration: %', sqlerrm;
    end;
  end if;
end;
$$;
