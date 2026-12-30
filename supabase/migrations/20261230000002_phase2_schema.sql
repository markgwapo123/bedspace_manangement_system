-- BoardMate Phase 02: Core PostgreSQL Schema (15 normalized tables)
-- Enforces:
--   - Multi-tenant referential integrity via composite (..., landlord_id) & (..., tenant_id, landlord_id) FKs
--   - Non-negative generated balance + status coherence on rental_bills
--   - Immutable financial reversal constraints on payments (no self-reversal, same tenant/landlord)
--   - Partial unique indexes supporting voidable bills and returning moved-out tenants

-- ============================================================================
-- 1. Domain Enums
-- ============================================================================

create type public.user_role as enum ('SUPER_ADMIN', 'LANDLORD', 'TENANT');
create type public.account_status as enum ('ACTIVE', 'SUSPENDED', 'DISABLED');
create type public.subscription_status as enum ('TRIAL', 'ACTIVE', 'EXPIRED', 'DISABLED');
create type public.tenant_status as enum ('PENDING_INVITE', 'ACTIVE', 'MOVED_OUT');
create type public.invitation_status as enum ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');
create type public.bill_status as enum ('UNPAID', 'PARTIAL', 'PAID', 'OVERDUE', 'VOID');
create type public.payment_method as enum ('CASH', 'BANK_TRANSFER', 'GCASH', 'MAYA', 'CHECK', 'OTHER');
create type public.notification_type as enum ('UPCOMING_5D', 'DUE_TODAY', 'OVERDUE_DAILY', 'MANUAL_ALERT');
create type public.notification_status as enum ('PENDING', 'SENT', 'CANCELLED', 'FAILED');
create type public.platform_transaction_type as enum ('ACTIVATION', 'RENEWAL', 'REACTIVATION', 'ADJUSTMENT');

-- ============================================================================
-- 2. Shared Timestamp Trigger Helper
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================
-- 3. Core Tables (ordered topologically by foreign-key dependencies)
-- ============================================================================

-- 3.1 Users (1:1 identity profile linked to auth.users)
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text,
  role public.user_role not null,
  account_status public.account_status not null default 'ACTIVE',
  email_verified_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_email_not_blank check (length(trim(email)) > 0)
);

create unique index users_email_lower_uidx on public.users (lower(email));
create index users_role_status_idx on public.users (role, account_status);

create trigger trg_users_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

-- 3.2 Landlord Profiles (tenant root for multi-tenant ownership)
create table public.landlord_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete restrict,
  business_name text not null,
  contact_email text,
  contact_phone text,
  address text,
  timezone text not null default 'Asia/Manila',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landlord_business_name_not_blank check (length(trim(business_name)) > 0),
  constraint landlord_timezone_not_blank check (length(trim(timezone)) > 0)
);

create trigger trg_landlord_profiles_updated_at
  before update on public.landlord_profiles
  for each row execute function public.set_updated_at();

-- 3.3 Subscriptions (separate from user account_status; 1 current state per landlord)
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null unique references public.landlord_profiles (id) on delete restrict,
  plan_name text not null default 'TRIAL',
  status public.subscription_status not null default 'TRIAL',
  trial_starts_at timestamptz not null,
  trial_ends_at timestamptz not null,
  current_period_starts_at timestamptz,
  current_period_ends_at timestamptz,
  activated_by uuid references public.users (id) on delete restrict,
  activated_at timestamptz,
  expired_at timestamptz,
  disabled_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_id_landlord_uniq unique (id, landlord_id),
  constraint subscriptions_trial_range_valid check (trial_ends_at > trial_starts_at),
  constraint subscriptions_period_range_valid check (
    current_period_ends_at is null
    or current_period_starts_at is null
    or current_period_ends_at > current_period_starts_at
  )
);

create index subscriptions_status_trial_idx on public.subscriptions (status, trial_ends_at);
create index subscriptions_status_period_idx on public.subscriptions (status, current_period_ends_at);

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- 3.4 Properties (boarding houses owned by a landlord)
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.landlord_profiles (id) on delete restrict,
  name text not null,
  address text not null,
  description text,
  timezone text not null default 'Asia/Manila',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint properties_name_not_blank check (length(trim(name)) > 0),
  constraint properties_address_not_blank check (length(trim(address)) > 0),
  constraint properties_id_landlord_uniq unique (id, landlord_id)
);

create index properties_landlord_active_idx on public.properties (landlord_id, is_active);

create trigger trg_properties_updated_at
  before update on public.properties
  for each row execute function public.set_updated_at();

-- 3.5 Rooms (composite FK prevents assigning a room to another landlord's property)
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.landlord_profiles (id) on delete restrict,
  property_id uuid not null,
  room_number text not null,
  room_type text not null,
  capacity integer not null check (capacity > 0),
  monthly_rate numeric(12,2) not null check (monthly_rate >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_number_not_blank check (length(trim(room_number)) > 0),
  constraint rooms_type_not_blank check (length(trim(room_type)) > 0),
  constraint rooms_property_landlord_fk
    foreign key (property_id, landlord_id) references public.properties (id, landlord_id) on delete restrict,
  constraint rooms_property_room_number_uniq unique (property_id, room_number),
  constraint rooms_id_property_landlord_uniq unique (id, property_id, landlord_id)
);

create index rooms_landlord_property_idx on public.rooms (landlord_id, property_id, is_active);

create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.set_updated_at();

-- 3.6 Tenants (composite FKs guarantee property + room belong to the same landlord)
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.landlord_profiles (id) on delete restrict,
  user_id uuid references public.users (id) on delete set null,
  property_id uuid not null,
  room_id uuid,
  full_name text not null,
  email text not null,
  phone text,
  emergency_contact text,
  status public.tenant_status not null default 'PENDING_INVITE',
  move_in_date date not null,
  move_out_date date,
  monthly_rent numeric(12,2) not null check (monthly_rent >= 0),
  security_deposit numeric(12,2) not null default 0 check (security_deposit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenants_full_name_not_blank check (length(trim(full_name)) > 0),
  constraint tenants_email_not_blank check (length(trim(email)) > 0),
  constraint tenants_dates_valid check (move_out_date is null or move_out_date >= move_in_date),
  constraint tenants_active_requires_room check (status <> 'ACTIVE' or room_id is not null),
  constraint tenants_property_landlord_fk
    foreign key (property_id, landlord_id) references public.properties (id, landlord_id) on delete restrict,
  constraint tenants_room_property_landlord_fk
    foreign key (room_id, property_id, landlord_id) references public.rooms (id, property_id, landlord_id) on delete restrict,
  constraint tenants_id_landlord_uniq unique (id, landlord_id)
);

create index tenants_landlord_status_idx on public.tenants (landlord_id, status);
create index tenants_user_id_idx on public.tenants (user_id) where user_id is not null;
create index tenants_room_active_idx on public.tenants (room_id) where status = 'ACTIVE';
create unique index tenants_active_user_uidx
  on public.tenants (user_id)
  where user_id is not null and status <> 'MOVED_OUT';
create unique index tenants_landlord_active_email_uidx
  on public.tenants (landlord_id, lower(email))
  where status <> 'MOVED_OUT';

create trigger trg_tenants_updated_at
  before update on public.tenants
  for each row execute function public.set_updated_at();

-- 3.7 Invitations (stores SHA-256 token hash only; never plaintext tokens or passwords)
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null,
  tenant_id uuid not null,
  email text not null,
  token_hash text not null unique,
  status public.invitation_status not null default 'PENDING',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint invitations_email_not_blank check (length(trim(email)) > 0),
  constraint invitations_token_hash_not_blank check (length(trim(token_hash)) > 0),
  constraint invitations_expires_after_created check (expires_at > created_at),
  constraint invitations_tenant_landlord_fk
    foreign key (tenant_id, landlord_id) references public.tenants (id, landlord_id) on delete restrict
);

create index invitations_landlord_status_idx on public.invitations (landlord_id, status, expires_at);
create index invitations_tenant_idx on public.invitations (tenant_id, created_at desc);
create unique index invitations_tenant_pending_uidx
  on public.invitations (tenant_id)
  where status = 'PENDING';

-- 3.8 Rental Bills (generated non-negative balance; voidable for immutable corrections)
create table public.rental_bills (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null,
  tenant_id uuid not null,
  property_id uuid not null,
  room_id uuid not null,
  billing_period_start date not null,
  billing_period_end date not null,
  due_date date not null,
  amount_due numeric(12,2) not null check (amount_due > 0),
  amount_paid numeric(12,2) not null default 0 check (amount_paid >= 0 and amount_paid <= amount_due),
  balance numeric(12,2) generated always as (amount_due - amount_paid) stored,
  status public.bill_status not null default 'UNPAID',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rental_bills_period_valid check (billing_period_end >= billing_period_start),
  constraint rental_bills_status_payment_coherent check (
    (status = 'VOID' and amount_paid = 0)
    or (status = 'PAID' and amount_paid = amount_due)
    or (status = 'PARTIAL' and amount_paid > 0 and amount_paid < amount_due)
    or (status = 'UNPAID' and amount_paid = 0)
    or (status = 'OVERDUE' and amount_paid < amount_due)
  ),
  constraint rental_bills_id_landlord_uniq unique (id, landlord_id),
  constraint rental_bills_id_tenant_landlord_uniq unique (id, tenant_id, landlord_id),
  constraint rental_bills_tenant_landlord_fk
    foreign key (tenant_id, landlord_id) references public.tenants (id, landlord_id) on delete restrict,
  constraint rental_bills_room_property_landlord_fk
    foreign key (room_id, property_id, landlord_id) references public.rooms (id, property_id, landlord_id) on delete restrict
);

create unique index rental_bills_tenant_period_active_uidx
  on public.rental_bills (tenant_id, billing_period_start, billing_period_end)
  where status <> 'VOID';
create index rental_bills_landlord_due_status_idx on public.rental_bills (landlord_id, due_date, status);
create index rental_bills_tenant_due_idx on public.rental_bills (tenant_id, due_date desc);

create trigger trg_rental_bills_updated_at
  before update on public.rental_bills
  for each row execute function public.set_updated_at();

-- 3.9 Payments (append-only financial ledger; written via atomic RPCs only)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null,
  tenant_id uuid not null,
  amount numeric(12,2) not null check (amount <> 0),
  payment_date date not null,
  method public.payment_method not null,
  reference_number text,
  notes text,
  is_reversal boolean not null default false,
  reverses_payment_id uuid,
  recorded_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint payments_reversal_invariant check (
    (is_reversal = false and amount > 0 and reverses_payment_id is null)
    or (is_reversal = true and amount < 0 and reverses_payment_id is not null)
  ),
  constraint payments_no_self_reversal check (
    reverses_payment_id is null or reverses_payment_id <> id
  ),
  constraint payments_id_landlord_uniq unique (id, landlord_id),
  constraint payments_id_tenant_landlord_uniq unique (id, tenant_id, landlord_id),
  constraint payments_tenant_landlord_fk
    foreign key (tenant_id, landlord_id) references public.tenants (id, landlord_id) on delete restrict,
  constraint payments_reverses_tenant_landlord_fk
    foreign key (reverses_payment_id, tenant_id, landlord_id)
    references public.payments (id, tenant_id, landlord_id) on delete restrict
);

create index payments_landlord_tenant_date_idx on public.payments (landlord_id, tenant_id, payment_date desc);
create unique index payments_reverses_payment_uidx
  on public.payments (reverses_payment_id)
  where reverses_payment_id is not null;

-- 3.10 Payment Allocations (composite tenant+landlord FKs prevent cross-tenant allocations)
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null,
  tenant_id uuid not null,
  payment_id uuid not null,
  bill_id uuid not null,
  amount_allocated numeric(12,2) not null check (amount_allocated <> 0),
  created_at timestamptz not null default now(),
  constraint payment_allocations_payment_tenant_landlord_fk
    foreign key (payment_id, tenant_id, landlord_id)
    references public.payments (id, tenant_id, landlord_id) on delete restrict,
  constraint payment_allocations_bill_tenant_landlord_fk
    foreign key (bill_id, tenant_id, landlord_id)
    references public.rental_bills (id, tenant_id, landlord_id) on delete restrict
);

create index payment_allocations_payment_bill_idx on public.payment_allocations (payment_id, bill_id);
create index payment_allocations_bill_idx on public.payment_allocations (bill_id);

-- 3.11 Expenses (landlord operating expenses; soft-void via is_void)
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.landlord_profiles (id) on delete restrict,
  property_id uuid,
  category text not null,
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null,
  recorded_by uuid not null references public.users (id) on delete restrict,
  is_void boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_category_not_blank check (length(trim(category)) > 0),
  constraint expenses_description_not_blank check (length(trim(description)) > 0),
  constraint expenses_property_landlord_fk
    foreign key (property_id, landlord_id) references public.properties (id, landlord_id) on delete restrict
);

create index expenses_landlord_date_idx on public.expenses (landlord_id, expense_date desc);

create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

-- 3.12 Notifications (scheduled reminders + one-way manual alerts; idempotent)
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null,
  tenant_id uuid not null,
  bill_id uuid,
  type public.notification_type not null,
  title text not null,
  message text not null,
  idempotency_key text unique,
  scheduled_for timestamptz,
  sent_at timestamptz not null default now(),
  read_at timestamptz,
  status public.notification_status not null default 'SENT',
  created_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint notifications_title_not_blank check (length(trim(title)) > 0),
  constraint notifications_message_not_blank check (length(trim(message)) > 0),
  constraint notifications_tenant_landlord_fk
    foreign key (tenant_id, landlord_id) references public.tenants (id, landlord_id) on delete restrict,
  constraint notifications_bill_tenant_landlord_fk
    foreign key (bill_id, tenant_id, landlord_id)
    references public.rental_bills (id, tenant_id, landlord_id) on delete restrict
);

create index notifications_tenant_created_idx on public.notifications (tenant_id, created_at desc);
create index notifications_landlord_created_idx on public.notifications (landlord_id, created_at desc);

-- 3.13 Announcements (Super Admin platform broadcasts)
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  target_role public.user_role,
  is_published boolean not null default false,
  published_at timestamptz,
  expires_at timestamptz,
  created_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_title_not_blank check (length(trim(title)) > 0),
  constraint announcements_body_not_blank check (length(trim(body)) > 0)
);

create index announcements_published_idx on public.announcements (is_published, target_role, published_at desc);

create trigger trg_announcements_updated_at
  before update on public.announcements
  for each row execute function public.set_updated_at();

-- 3.14 Platform Transactions (append-only subscription financial records)
create table public.platform_transactions (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.landlord_profiles (id) on delete restrict,
  subscription_id uuid not null,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'PHP',
  transaction_type public.platform_transaction_type not null,
  reference_number text,
  notes text,
  recorded_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint platform_transactions_currency_not_blank check (length(trim(currency)) > 0),
  constraint platform_transactions_subscription_landlord_fk
    foreign key (subscription_id, landlord_id)
    references public.subscriptions (id, landlord_id) on delete restrict
);

create index platform_transactions_landlord_created_idx
  on public.platform_transactions (landlord_id, created_at desc);

-- 3.15 Audit Logs (append-only security and financial trail; written by trusted server code)
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.users (id) on delete restrict,
  actor_role public.user_role,
  landlord_id uuid references public.landlord_profiles (id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint audit_logs_action_not_blank check (length(trim(action)) > 0),
  constraint audit_logs_entity_type_not_blank check (length(trim(entity_type)) > 0)
);

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_landlord_created_idx on public.audit_logs (landlord_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);
