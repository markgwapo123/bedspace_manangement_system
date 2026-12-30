-- BoardMate Phase 02 Additive Alignment Migration
-- Aligns Phase 02 schema with BoardMate_Landlord_and_Tenant_System_Flow.pdf (Doc 2):
--   - properties: optional contact info (viewable by assigned tenants without exposing landlord_profiles) & image_urls
--   - rooms: description & explicit is_under_maintenance operational flag (occupancy statuses remain derived)
--   - tenants: address & recurring rent_due_day (1..31)
--   - rental_bills: optional itemized base_rent & adjustments (amount_due = base_rent + adjustments)
--   - expenses: optional receipt_path (private Supabase Storage path)

alter table public.properties
  add column if not exists contact_phone text,
  add column if not exists contact_email text,
  add column if not exists image_urls text[] not null default '{}';

alter table public.rooms
  add column if not exists description text,
  add column if not exists is_under_maintenance boolean not null default false;

alter table public.tenants
  add column if not exists address text,
  add column if not exists rent_due_day smallint;

alter table public.tenants
  drop constraint if exists tenants_rent_due_day_valid;
alter table public.tenants
  add constraint tenants_rent_due_day_valid
    check (rent_due_day is null or (rent_due_day between 1 and 31));

alter table public.rental_bills
  add column if not exists base_rent numeric(12,2),
  add column if not exists adjustments numeric(12,2) not null default 0;

alter table public.rental_bills
  drop constraint if exists rental_bills_itemized_total_valid;
alter table public.rental_bills
  add constraint rental_bills_itemized_total_valid
    check (base_rent is null or (base_rent >= 0 and amount_due = base_rent + adjustments));

alter table public.expenses
  add column if not exists receipt_path text;

-- Keep rental_bills mutation guard synced so base_rent & adjustments cannot be altered after partial/full payment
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
     or new.base_rent is distinct from old.base_rent
     or new.adjustments is distinct from old.adjustments
     or new.amount_due is distinct from old.amount_due
  ) then
    raise exception 'Cannot alter financial terms of a bill with allocated payments'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_rental_bills_mutation() from public, anon;
