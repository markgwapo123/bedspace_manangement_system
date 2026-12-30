import { describe, expect, it } from 'vitest';
import schemaSql from '../../supabase/migrations/20261230000002_phase2_schema.sql?raw';
import rlsSql from '../../supabase/migrations/20261230000003_phase2_rls.sql?raw';

const ALL_TABLES = [
  'users',
  'landlord_profiles',
  'subscriptions',
  'properties',
  'rooms',
  'tenants',
  'invitations',
  'rental_bills',
  'payments',
  'payment_allocations',
  'expenses',
  'notifications',
  'announcements',
  'platform_transactions',
  'audit_logs',
] as const;

const IMMUTABLE_NO_DELETE_TABLES = [
  'rental_bills',
  'payments',
  'payment_allocations',
  'platform_transactions',
  'audit_logs',
] as const;

const APPEND_ONLY_TABLES = [
  'payments',
  'payment_allocations',
  'platform_transactions',
  'audit_logs',
] as const;

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 02 PostgreSQL schema migration invariants', () => {
  const normSchema = normalizeSql(schemaSql);

  it('creates all 15 normalized BoardMate tables', () => {
    for (const table of ALL_TABLES) {
      expect(normSchema).toContain(`create table public.${table} (`);
    }
  });

  it('enforces normalized unique email on users and unique idempotency_key on notifications', () => {
    expect(normSchema).toContain('unique index users_email_lower_uidx on public.users (lower(email))');
    expect(normSchema).toMatch(/idempotency_key text unique/);
  });

  it('enforces composite multi-tenant foreign keys to prevent cross-tenant references', () => {
    expect(normSchema).toContain(
      'foreign key (property_id, landlord_id) references public.properties (id, landlord_id)',
    );
    expect(normSchema).toContain(
      'foreign key (room_id, property_id, landlord_id) references public.rooms (id, property_id, landlord_id)',
    );
    expect(normSchema).toContain(
      'foreign key (tenant_id, landlord_id) references public.tenants (id, landlord_id)',
    );
    expect(normSchema).toContain(
      'foreign key (payment_id, tenant_id, landlord_id) references public.payments (id, tenant_id, landlord_id)',
    );
    expect(normSchema).toContain(
      'foreign key (bill_id, tenant_id, landlord_id) references public.rental_bills (id, tenant_id, landlord_id)',
    );
  });

  it('enforces non-negative generated balance on rental_bills and reversal check on payments', () => {
    expect(normSchema).toContain(
      'balance numeric(12,2) generated always as (amount_due - amount_paid) stored',
    );
    expect(normSchema).toContain('check (amount_paid >= 0 and amount_paid <= amount_due)');
    expect(normSchema).toContain('is_reversal = false and amount > 0 and reverses_payment_id is null');
    expect(normSchema).toContain('is_reversal = true and amount < 0 and reverses_payment_id is not null');
    expect(normSchema).toContain('reverses_payment_id <> id');
    expect(normSchema).toContain(
      'foreign key (payment_id, tenant_id, landlord_id) references public.payments (id, tenant_id, landlord_id)',
    );
    expect(normSchema).toContain(
      'foreign key (bill_id, tenant_id, landlord_id) references public.rental_bills (id, tenant_id, landlord_id)',
    );
  });

  it('uses partial unique indexes for voidable rental_bills and re-invitable moved-out tenants', () => {
    expect(normSchema).toContain(
      "unique index rental_bills_tenant_period_active_uidx on public.rental_bills (tenant_id, billing_period_start, billing_period_end) where status <> 'void'",
    );
    expect(normSchema).toContain(
      "unique index tenants_active_user_uidx on public.tenants (user_id) where user_id is not null and status <> 'moved_out'",
    );
  });

  it('never checks current_user inside any SECURITY DEFINER function across all migrations', () => {
    const combined = `${normSchema} ${normalizeSql(rlsSql)}`;
    const fnBlocks = combined.split('create or replace function ').slice(1);
    const definerBlocks = fnBlocks.filter((b) => b.includes('security definer'));

    expect(definerBlocks.length).toBeGreaterThanOrEqual(5);
    for (const block of definerBlocks) {
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });
});

describe('Phase 02 Row Level Security (RLS) migration invariants', () => {
  const normRls = normalizeSql(rlsSql);

  it('enables and forces Row Level Security on all 15 tables', () => {
    for (const table of ALL_TABLES) {
      expect(normRls).toContain(`alter table public.${table} enable row level security;`);
      expect(normRls).toContain(`alter table public.${table} force row level security;`);
    }
  });

  it('revokes anon table privileges and revokes TRUNCATE/TRIGGER/REFERENCES from authenticated', () => {
    for (const table of ALL_TABLES) {
      expect(normRls).toContain(`revoke all on table public.${table} from public, anon;`);
    }
    expect(normRls).toContain(
      'revoke truncate, trigger, references on all tables in schema public from authenticated;',
    );
  });

  it('uses SECURITY INVOKER column-guard triggers for users, tenants, invitations, rental_bills, expenses, and notifications', () => {
    const requiredGuards = [
      'public.guard_user_profile_update()',
      'public.guard_tenants_mutation()',
      'public.guard_invitations_update()',
      'public.guard_rental_bills_mutation()',
      'public.guard_expenses_update()',
      'public.guard_tenant_notification_update()',
    ];
    for (const fn of requiredGuards) {
      expect(normRls).toContain(`function ${fn}`);
    }
    // Every guard function must be SECURITY INVOKER so current_user reflects the actual caller
    const guardBlocks = normRls
      .split('create or replace function public.guard_')
      .slice(1);
    expect(guardBlocks.length).toBe(requiredGuards.length);
    for (const block of guardBlocks) {
      expect(block).toContain('security invoker');
      expect(block).not.toContain('security definer');
    }
  });

  it('hardens every SECURITY DEFINER function with empty search_path, zero-param helpers, and service_role audit grant', () => {
    const definerBlocks = normRls.split('create or replace function ').slice(1);
    const securityDefinerBlocks = definerBlocks.filter((block) =>
      block.includes('security definer'),
    );

    expect(securityDefinerBlocks.length).toBeGreaterThanOrEqual(5);
    for (const block of securityDefinerBlocks) {
      expect(block).toContain("set search_path = ''");
    }

    expect(normRls).toContain('function public.current_landlord_has_active_subscription()');
    expect(normRls).toContain('function public.current_tenant_landlord_has_active_subscription()');
    expect(normRls).toContain(
      'grant execute on function public.write_audit_log(uuid, public.user_role, uuid, text, text, uuid, jsonb) to service_role;',
    );
  });

  it('blocks suspended or disabled users from reading broadcast announcements', () => {
    expect(normRls).toMatch(
      /create policy "authenticated_select_published_announcements"[^;]+\(select public\.current_user_role\(\)\) is not null/i,
    );
  });

  it('forbids direct client INSERT on payments and payment_allocations (RPC-only accounting)', () => {
    expect(normRls).not.toMatch(/create policy [^;]+ on public\.payments for insert/i);
    expect(normRls).not.toMatch(/create policy [^;]+ on public\.payment_allocations for insert/i);
  });

  it('forbids DELETE policies on immutable financial and audit tables', () => {
    for (const table of IMMUTABLE_NO_DELETE_TABLES) {
      const deletePolicyRegex = new RegExp(`create policy [^;]+ on public\\.${table} for delete`, 'i');
      expect(normRls).not.toMatch(deletePolicyRegex);
    }
  });

  it('forbids UPDATE policies on append-only financial and audit tables', () => {
    for (const table of APPEND_ONLY_TABLES) {
      const updatePolicyRegex = new RegExp(`create policy [^;]+ on public\\.${table} for update`, 'i');
      expect(normRls).not.toMatch(updatePolicyRegex);
    }
  });

  it('forbids direct client INSERT policies on audit_logs, users, and landlord subscriptions', () => {
    expect(normRls).not.toMatch(/create policy [^;]+ on public\.audit_logs for insert/i);
    expect(normRls).not.toMatch(/create policy [^;]+ on public\.users for insert/i);
    expect(normRls).not.toMatch(/create policy "landlord[^"]*" on public\.subscriptions for (insert|update|delete)/i);
  });

  it('gates landlord management tables behind active subscription check', () => {
    const landlordManagedTables = [
      'properties',
      'rooms',
      'tenants',
      'invitations',
      'rental_bills',
      'payments',
      'payment_allocations',
      'expenses',
      'notifications',
    ];
    for (const table of landlordManagedTables) {
      const pattern = new RegExp(
        `on public\\.${table} for [^;]+current_landlord_has_active_subscription\\(\\)`,
        'i',
      );
      expect(normRls).toMatch(pattern);
    }
  });
});
