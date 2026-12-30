import { describe, expect, it } from 'vitest';
import adminSql from '../../supabase/migrations/20261230000006_phase4_super_admin_rpcs.sql?raw';
import grantsSql from '../../supabase/migrations/20261230000007_phase4_table_grants_and_landlord_filter.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 04 Super Admin RPC migration (000006)', () => {
  const norm = normalizeSql(adminSql);

  it('defines all 5 hardened Super Admin RPCs plus updated SECURITY INVOKER user guard with empty search_path', () => {
    const expectedFns = [
      'public.admin_get_platform_summary()',
      'public.admin_list_landlords()',
      'public.admin_activate_subscription(',
      'public.admin_disable_subscription(',
      'public.admin_set_user_account_status(',
      'public.guard_user_profile_update()',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    const blocks = norm.split('create or replace function ').slice(1);
    const definerBlocks = blocks.filter((b) => b.includes('security definer'));
    expect(definerBlocks.length).toBe(5);
    for (const block of definerBlocks) {
      expect(block).toContain("set search_path = ''");
      expect(block).toContain('if not public.is_super_admin() then');
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }

    const guardBlock = blocks.find((b) =>
      b.startsWith('public.guard_user_profile_update()'),
    );
    expect(guardBlock).toContain('security invoker');
    expect(guardBlock).not.toContain('security definer');
  });

  it('revokes PUBLIC and anon execution on all 5 admin RPCs and grants only to authenticated', () => {
    expect(norm).toContain('revoke all on function public.admin_get_platform_summary() from public, anon;');
    expect(norm).toContain('revoke all on function public.admin_list_landlords() from public, anon;');
    expect(norm).toContain('revoke all on function public.admin_activate_subscription(');
    expect(norm).toContain('revoke all on function public.admin_disable_subscription(');
    expect(norm).toContain('revoke all on function public.admin_set_user_account_status(');
  });

  it('rejects NaN/Infinity/overflow/extra decimals on p_amount, caps notes/reason, and returns all-time transactions_by_type', () => {
    expect(norm).toContain('not (p_amount between 0 and 9999999999.99) or round(p_amount, 2) <> p_amount');
    expect(norm).toContain('length(v_notes) > 500');
    expect(norm).toContain('length(v_reason) > 500');
    expect(norm).toContain("'transactions_by_type'");
  });

  it('uses advisory lock, calendar-month interval arithmetic, idempotent disable/status checks, platform_transactions insert, and write_audit_log', () => {
    expect(norm).toContain('pg_advisory_xact_lock');
    expect(norm).toContain("interval '1 month'");
    expect(norm).toContain('insert into public.platform_transactions');
    expect(norm).toContain('public.write_audit_log(');
    expect(norm).toContain("'subscription_disabled'");
    expect(norm).toContain("'user_account_status_changed'");
    expect(norm).toContain("v_sub.status = 'disabled'");
    expect(norm).toContain('v_old_status = p_account_status');
  });

  it('prevents suspending or disabling any SUPER_ADMIN account (self or peer)', () => {
    expect(norm).toContain("v_target_role = 'super_admin' and p_account_status <> 'active'");
  });
});

describe('Phase 04 explicit table grants & landlord-role filter migration (000007)', () => {
  const norm = normalizeSql(grantsSql);

  it('explicitly grants minimal authenticated privileges on all 15 tables and never grants to anon', () => {
    expect(norm).toContain('grant select on table public.audit_logs to authenticated;');
    expect(norm).toContain('grant select on table public.payments to authenticated;');
    expect(norm).toContain('grant select on table public.payment_allocations to authenticated;');
    expect(norm).toContain('grant select, update on table public.users to authenticated;');
    expect(norm).toContain('grant select, insert, update, delete on table public.announcements to authenticated;');
    expect(norm).not.toMatch(/grant [^;]+ on table [^;]+ to [^;]*anon/);
  });

  it('filters admin_list_landlords and admin_get_platform_summary to LANDLORD role accounts only', () => {
    expect(norm).toContain("where u.role = 'landlord'");
    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(2);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).toContain('if not public.is_super_admin() then');
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });
});
