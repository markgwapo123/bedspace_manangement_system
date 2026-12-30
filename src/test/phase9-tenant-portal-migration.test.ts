import { describe, expect, it } from 'vitest';
import tenantPortalSql from '../../supabase/migrations/20261230000012_phase9_tenant_portal.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 09 Tenant Portal migration (000012)', () => {
  const norm = normalizeSql(tenantPortalSql);

  it('defines all 4 hardened SECURITY DEFINER tenant RPCs with empty search_path, zero current_user checks, and no landlord_profiles/token_hash exposure', () => {
    const expectedFns = [
      'public.tenant_get_portal_overview(',
      'public.tenant_list_bills(',
      'public.tenant_list_payments(',
      'public.tenant_update_profile(',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    expect(norm).not.toContain('p_tenant_id');
    expect(norm).not.toContain('p_landlord_id');
    expect(norm).not.toContain('token_hash');

    const fnBlocks = norm.split('create or replace function ').slice(1);
    const tenantRpcBlocks = fnBlocks.filter((b) =>
      b.startsWith('public.tenant_'),
    );
    expect(tenantRpcBlocks.length).toBe(4);
    for (const block of tenantRpcBlocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
      expect(block).toContain("u.role = 'tenant'");
      expect(block).toContain("u.account_status = 'active'");
      expect(block).not.toContain('landlord_profiles');
    }
  });

  it('hardens direct users updates, landlord active-account checks for tenant read-only mode, and SENT-only notification visibility', () => {
    expect(norm).toContain('t.user_id = v_uid');

    // C1: Block direct tenant PATCH on public.users
    expect(norm).toContain('drop policy if exists "self_update_users" on public.users');
    expect(norm).toContain("role in ('super_admin', 'landlord')");
    expect(norm).toContain("old.role = 'tenant'");
    expect(norm).toContain('new.last_login_at is distinct from old.last_login_at');

    // C2: Suspended/disabled landlords trigger tenant read-only mode
    const subHelper =
      norm
        .split(
          'create or replace function public.current_tenant_landlord_has_active_subscription',
        )[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(subHelper).toContain("lu.role = 'landlord'");
    expect(subHelper).toContain("lu.account_status = 'active'");

    const authCtxFn =
      norm
        .split('create or replace function public.get_my_auth_context')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(authCtxFn).toContain("lu.role = 'landlord'");
    expect(authCtxFn).toContain("lu.account_status = 'active'");

    // I1: Filter notifications to SENT only
    const overviewFn =
      norm
        .split('create or replace function public.tenant_get_portal_overview')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(overviewFn).toContain("n.status = 'sent'");
    expect(norm).toContain("and status = 'sent'");

    const updateFn =
      norm
        .split('create or replace function public.tenant_update_profile')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(updateFn).toContain('current_active_tenant_id()');
    expect(updateFn).toContain('current_tenant_landlord_has_active_subscription()');
    expect(updateFn).toContain("'tenant_profile_updated'");
  });

  it('revokes public/anon execute and grants authenticated execute on all 4 RPCs', () => {
    expect(norm).toContain(
      'revoke all on function public.tenant_get_portal_overview() from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_get_portal_overview() to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.tenant_list_bills() from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_list_bills() to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.tenant_list_payments() from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_list_payments() to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.tenant_update_profile(text, text, text) from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_update_profile(text, text, text) to authenticated;',
    );
  });
});
