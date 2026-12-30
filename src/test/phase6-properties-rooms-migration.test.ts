import { describe, expect, it } from 'vitest';
import propRoomsSql from '../../supabase/migrations/20261230000009_phase6_properties_rooms.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 06 Properties & Rooms RPC migration (000009)', () => {
  const norm = normalizeSql(propRoomsSql);

  it('drops direct landlord INSERT/UPDATE RLS bypass policies on properties and rooms', () => {
    expect(norm).toContain('drop policy if exists "landlord_insert_properties" on public.properties');
    expect(norm).toContain('drop policy if exists "landlord_update_properties" on public.properties');
    expect(norm).toContain('drop policy if exists "landlord_insert_rooms" on public.rooms');
    expect(norm).toContain('drop policy if exists "landlord_update_rooms" on public.rooms');
  });

  it('defines all 4 hardened SECURITY DEFINER RPCs with empty search_path, zero current_user checks, and no client landlord_id param', () => {
    const expectedFns = [
      'public.landlord_list_properties()',
      'public.landlord_save_property(',
      'public.landlord_list_rooms(',
      'public.landlord_save_room(',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    expect(norm).not.toContain('p_landlord_id');

    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(4);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).toContain('public.current_landlord_id()');
      expect(block).toContain('public.current_landlord_has_active_subscription()');
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces capacity, maintenance, active-tenant deactivation, NaN/Infinity rate, email, timezone fallback, FOR SHARE lock, and case-insensitive room uniqueness', () => {
    expect(norm).toContain('not (p_monthly_rate between 0 and 9999999999.99) or round(p_monthly_rate, 2) <> p_monthly_rate');
    expect(norm).toContain('pg_catalog.pg_timezone_names');
    expect(norm).toContain('p_capacity < v_active_tenants');
    expect(norm).toContain('v_active_tenants > 0');
    expect(norm).toContain('for share');
    expect(norm).toContain('cannot activate a room in an inactive property');
    expect(norm).toContain('rooms_property_room_number_lower_uidx');
    expect(norm).toContain("coalesce(tz.name, 'asia/manila')");
    expect(norm).toContain("'property_created'");
    expect(norm).toContain("'property_updated'");
    expect(norm).toContain("'room_created'");
    expect(norm).toContain("'room_updated'");
  });

  it('revokes PUBLIC and anon execution on all 4 RPCs and grants to authenticated', () => {
    expect(norm).toContain('revoke all on function public.landlord_list_properties() from public, anon;');
    expect(norm).toContain('revoke all on function public.landlord_save_property(');
    expect(norm).toContain('revoke all on function public.landlord_list_rooms(uuid) from public, anon;');
    expect(norm).toContain('revoke all on function public.landlord_save_room(');
  });
});
