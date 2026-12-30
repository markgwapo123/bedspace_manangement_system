import { describe, expect, it } from 'vitest';
import alignSql from '../../supabase/migrations/20261230000004_phase2_flow_alignment.sql?raw';
import authSql from '../../supabase/migrations/20261230000005_phase3_auth_onboarding.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 02 Doc 2 flow alignment migration (000004)', () => {
  const norm = normalizeSql(alignSql);

  it('adds property contact/image fields, room maintenance/description, tenant address/due day, bill adjustments, and expense receipt path', () => {
    expect(norm).toContain('alter table public.properties');
    expect(norm).toContain('add column if not exists contact_phone text');
    expect(norm).toContain('add column if not exists contact_email text');
    expect(norm).toContain("add column if not exists image_urls text[] not null default '{}'");

    expect(norm).toContain('alter table public.rooms');
    expect(norm).toContain('add column if not exists description text');
    expect(norm).toContain('add column if not exists is_under_maintenance boolean not null default false');

    expect(norm).toContain('alter table public.tenants');
    expect(norm).toContain('add column if not exists address text');
    expect(norm).toContain('add column if not exists rent_due_day smallint');

    expect(norm).toContain('alter table public.rental_bills');
    expect(norm).toContain('add column if not exists base_rent numeric(12,2)');
    expect(norm).toContain('add column if not exists adjustments numeric(12,2) not null default 0');

    expect(norm).toContain('alter table public.expenses');
    expect(norm).toContain('add column if not exists receipt_path text');
  });

  it('keeps updated guard_rental_bills_mutation as SECURITY INVOKER with empty search_path', () => {
    expect(norm).toContain('function public.guard_rental_bills_mutation()');
    expect(norm).toContain('security invoker');
    expect(norm).not.toContain('security definer');
    expect(norm).toContain("set search_path = ''");
  });
});

describe('Phase 03 Auth & Landlord Onboarding migration (000005)', () => {
  const norm = normalizeSql(authSql);

  it('hardens every SECURITY DEFINER RPC with empty search_path, no current_user checks, and explicit grants', () => {
    const blocks = norm.split('create or replace function ').slice(1);
    const definerBlocks = blocks.filter((b) => b.includes('security definer'));

    expect(definerBlocks.length).toBeGreaterThanOrEqual(3);
    for (const block of definerBlocks) {
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }

    expect(norm).toContain('revoke all on function public.register_landlord_profile');
    expect(norm).toContain('grant execute on function public.register_landlord_profile');
    expect(norm).toContain('to authenticated;');
    expect(norm).toContain('revoke all on function public.get_my_auth_context() from public, anon;');
    expect(norm).toContain('grant execute on function public.get_my_auth_context() to authenticated;');
    expect(norm).toContain('revoke all on function public.touch_last_login() from public, anon;');
    expect(norm).toContain('grant execute on function public.touch_last_login() to authenticated;');
  });

  it('hardcodes LANDLORD role, uses 1 calendar month trial arithmetic, and writes an audit log', () => {
    expect(norm).toContain("'landlord'");
    expect(norm).toContain("interval '1 month'");
    expect(norm).toContain('public.write_audit_log(');
    expect(norm).toContain("'landlord_registered'");
  });

  it('rejects non-landlord or non-active existing accounts, serializes concurrent provisioning, and uses left join for tenant subscriptions', () => {
    expect(norm).toContain("v_existing_role <> 'landlord'");
    expect(norm).toContain("v_existing_status <> 'active'");
    expect(norm).toContain('pg_advisory_xact_lock');
    expect(norm).toContain('length(v_phone) > 40');
    expect(norm).not.toMatch(/\bfrom public\.tenants t join public\.subscriptions s/);
    expect(norm).toContain('left join public.subscriptions s on s.landlord_id = t.landlord_id');
  });
});
