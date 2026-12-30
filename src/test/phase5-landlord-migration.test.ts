import { describe, expect, it } from 'vitest';
import landlordSql from '../../supabase/migrations/20261230000008_phase5_landlord_dashboard_and_subscription.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 05 Landlord & Subscription RPC migration (000008)', () => {
  const norm = normalizeSql(landlordSql);

  it('defines all 3 hardened SECURITY DEFINER RPCs with empty search_path and zero current_user checks', () => {
    expect(norm).toContain('function public.landlord_get_dashboard_summary()');
    expect(norm).toContain('function public.landlord_update_profile(');
    expect(norm).toContain('function public.expire_overdue_subscriptions()');

    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(3);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces current_landlord_id() and active subscription check without accepting client landlord_id', () => {
    expect(norm).not.toContain('p_landlord_id');
    expect(norm).toContain('public.current_landlord_id()');
    expect(norm).toContain('public.current_landlord_has_active_subscription()');
  });

  it('validates IANA timezone and email format, drops direct landlord_profiles UPDATE bypass, joins active properties, and locks expiration deterministically', () => {
    expect(norm).toContain('pg_catalog.pg_timezone_names');
    expect(norm).toContain("'landlord_profile_updated'");
    expect(norm).toContain('drop policy if exists "landlord_update_own_profile" on public.landlord_profiles');
    expect(norm).toContain('join public.properties p on p.id = r.property_id and p.landlord_id = v_landlord_id and p.is_active = true');
    expect(norm).toContain('order by s.id for update skip locked');
    expect(norm).toContain("v_contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'");
  });

  it('locks expire_overdue_subscriptions strictly to service_role (revoked from public, anon, authenticated)', () => {
    expect(norm).toContain(
      'revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.expire_overdue_subscriptions() to service_role;',
    );
    expect(norm).toContain("'subscription_expired'");
  });
});
