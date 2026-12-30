import { describe, expect, it } from 'vitest';
import tenantSql from '../../supabase/migrations/20261230000010_phase7_tenants_invitations.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 07 Tenants & Secure Invitations RPC migration (000010)', () => {
  const norm = normalizeSql(tenantSql);

  it('drops direct landlord INSERT/UPDATE RLS policies and revokes table grants on tenants and invitations', () => {
    expect(norm).toContain('drop policy if exists "landlord_insert_tenants" on public.tenants');
    expect(norm).toContain('drop policy if exists "landlord_update_tenants" on public.tenants');
    expect(norm).toContain('drop policy if exists "landlord_insert_invitations" on public.invitations');
    expect(norm).toContain('drop policy if exists "landlord_update_invitations" on public.invitations');
    expect(norm).toContain('revoke insert, update on table public.tenants, public.invitations from authenticated');
  });

  it('defines all 8 hardened SECURITY DEFINER RPCs with empty search_path and zero current_user checks', () => {
    const expectedFns = [
      'public.landlord_list_tenants(',
      'public.landlord_create_tenant_with_invite(',
      'public.landlord_update_tenant(',
      'public.landlord_move_out_tenant(',
      'public.landlord_reissue_invitation(',
      'public.landlord_revoke_invitation(',
      'public.preview_tenant_invitation(',
      'public.accept_tenant_invitation(',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    expect(norm).not.toContain('p_landlord_id');

    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(11);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces top-down lock order, landlord active-account check, email verification, and pending-invite room capacity consistency', () => {
    const acceptFn = norm.split('create or replace function public.accept_tenant_invitation')[1] ?? '';
    const propLockIdx = acceptFn.indexOf('from public.properties p');
    const roomLockIdx = acceptFn.indexOf('from public.rooms r');
    const tenantLockIdx = acceptFn.indexOf('from public.tenants t where t.id =');
    const invLockIdx = acceptFn.indexOf('from public.invitations i where i.id =');

    expect(propLockIdx).toBeGreaterThan(-1);
    expect(roomLockIdx).toBeGreaterThan(propLockIdx);
    expect(tenantLockIdx).toBeGreaterThan(roomLockIdx);
    expect(invLockIdx).toBeGreaterThan(tenantLockIdx);

    expect(acceptFn).toContain("lu.role = 'landlord'");
    expect(acceptFn).toContain("lu.account_status = 'active'");
    expect(acceptFn).toContain('v_email_confirmed_at is null');
    expect(acceptFn).toContain('last_login_at = v_now');

    const previewFn = norm.split('create or replace function public.preview_tenant_invitation')[1]?.split('create or replace function ')[0] ?? '';
    expect(previewFn).toContain("lu.account_status = 'active'");
    expect(previewFn).toContain('< r.capacity');

    const reissueFn = norm.split('create or replace function public.landlord_reissue_invitation')[1]?.split('create or replace function ')[0] ?? '';
    expect(reissueFn).toContain('from public.properties p');
    expect(reissueFn).toContain('from public.rooms r');

    // Phase 06 room/property RPCs upgraded to account for PENDING_INVITE reserved slots
    expect(norm).toContain('function public.landlord_list_rooms(');
    expect(norm).toContain('function public.landlord_save_room(');
    expect(norm).toContain('function public.landlord_save_property(');
    expect(norm).toContain("'pending_invite_count'");
  });

  it('uses pgcrypto gen_random_bytes + sha256 digest and binds accept_tenant_invitation to auth email & TENANT role', () => {
    expect(norm).toContain('extensions.gen_random_bytes(32)');
    expect(norm).toContain("extensions.digest(");
    expect(norm).toContain("'sha256'");
    expect(norm).toContain('v_auth_email <> lower(v_inv.email)');
    expect(norm).toContain("v_existing_role <> 'tenant'");
    expect(norm).toContain("'tenant_invitation_accepted'");
    expect(norm).toContain("'tenant_moved_out'");
  });

  it('grants preview_tenant_invitation to anon+authenticated and accept_tenant_invitation to authenticated only', () => {
    expect(norm).toContain('revoke all on function public.preview_tenant_invitation(text) from public;');
    expect(norm).toContain('grant execute on function public.preview_tenant_invitation(text) to anon, authenticated;');
    expect(norm).toContain('revoke all on function public.accept_tenant_invitation(text) from public, anon;');
    expect(norm).toContain('grant execute on function public.accept_tenant_invitation(text) to authenticated;');
  });
});
