import { describe, expect, it } from 'vitest';
import phase12Sql from '../../supabase/migrations/20261230000015_phase12_security_hardening.sql?raw';
import vercelJsonRaw from '../../vercel.json?raw';

const ALL_MIGRATIONS = import.meta.glob<string>(
  '../../supabase/migrations/*.sql',
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

const DEAD_PLACEHOLDER_MATCHES = import.meta.glob(
  '../pages/portal/PortalPlaceholderPage.tsx',
);

const ALL_PUBLIC_TABLES = [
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

describe('Phase 12 Security Hardening & Whole-Project Invariants', () => {
  it('revokes remaining direct PostgREST policies/grants and routes announcements through audited RPCs', () => {
    const sql = phase12Sql.toLowerCase();

    for (const policy of [
      'super_admin_insert_subscriptions',
      'super_admin_update_subscriptions',
      'super_admin_insert_platform_transactions',
      'super_admin_update_landlord_profiles',
      'super_admin_update_users',
      'landlord_select_invitations',
      'super_admin_select_invitations',
      'super_admin_manage_announcements',
    ]) {
      expect(sql).toContain(`drop policy if exists "${policy}"`);
    }

    expect(sql).toContain(
      'revoke insert, update on public.subscriptions from authenticated',
    );
    expect(sql).toContain(
      'revoke insert on public.platform_transactions from authenticated',
    );
    expect(sql).toContain(
      'revoke update on public.landlord_profiles from authenticated',
    );
    expect(sql).toContain(
      'revoke select on public.invitations from authenticated',
    );
    expect(sql).toContain(
      'revoke insert, update, delete on public.announcements from authenticated',
    );
    expect(sql).toContain('create policy "super_admin_select_announcements"');

    for (const fn of [
      'admin_create_announcement',
      'admin_set_announcement_active',
      'admin_delete_announcement',
    ]) {
      expect(sql).toContain(`create or replace function public.${fn}(`);
      expect(sql).toContain(`revoke all on function public.${fn}(`);
      expect(sql).toContain(`grant execute on function public.${fn}(`);
    }
    expect(sql).toContain('from public, anon;');
    expect(sql).not.toMatch(/revoke all on function [^\n]+ from public;/);
    expect(sql).toContain('announcement_created');
    expect(sql).toContain('announcement_status_updated');
    expect(sql).toContain('announcement_deleted');
  });

  it('fixes accept_tenant_invitation lock-order retry, schedules subscription expiry, bounds user updates, and aligns dashboard overdue timezone', () => {
    const sql = phase12Sql.toLowerCase();

    // I1: accept_tenant_invitation fails fast on mismatch instead of retrying while holding tenant lock
    const acceptStart = sql.indexOf(
      'create or replace function public.accept_tenant_invitation(',
    );
    expect(acceptStart).toBeGreaterThan(-1);
    const acceptEnd = sql.indexOf('$$;', acceptStart);
    const acceptBody = sql.slice(acceptStart, acceptEnd);
    expect(acceptBody).not.toContain('while v_attempt');
    expect(acceptBody).toContain("errcode = '40001'");

    // I2: permission-safe pg_cron schedule for expire_overdue_subscriptions()
    expect(sql).toContain('boardmate-expire-subscriptions-hourly');
    expect(sql).toContain('public.expire_overdue_subscriptions()');
    expect(sql).toContain('insufficient_privilege');

    // M3: guard_user_profile_update length bounds + landlord active subscription in self_update_users
    expect(sql).toContain('length(trim(coalesce(new.full_name');
    expect(sql).toContain('length(new.phone) > 40');
    expect(sql).toContain('current_landlord_has_active_subscription()');

    // M4: landlord_get_dashboard_summary evaluates overdue per property timezone
    const dashStart = sql.indexOf(
      'create or replace function public.landlord_get_dashboard_summary(',
    );
    expect(dashStart).toBeGreaterThan(-1);
    const dashEnd = sql.indexOf('$$;', dashStart);
    const dashBody = sql.slice(dashStart, dashEnd);
    expect(dashBody).toContain('join public.properties p');
    expect(dashBody).toContain('p.timezone');
    expect(dashBody).toContain('pg_catalog.pg_timezone_names');
  });

  it('enforces RLS, FORCE RLS, and SECURITY DEFINER hygiene across all 15 migrations', () => {
    const migrationEntries = Object.entries(ALL_MIGRATIONS).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    expect(migrationEntries.length).toBe(15);

    const allSql = migrationEntries
      .map(([, content]) => content.toLowerCase())
      .join('\n');

    for (const table of ALL_PUBLIC_TABLES) {
      expect(allSql).toContain(
        `alter table public.${table} enable row level security`,
      );
      expect(allSql).toContain(
        `alter table public.${table} force row level security`,
      );
    }

    // Verify every SECURITY DEFINER function across all migrations sets search_path = '' and avoids current_user
    const fnBlocks = allSql.split('create or replace function ').slice(1);
    expect(fnBlocks.length).toBeGreaterThan(25);
    for (const block of fnBlocks) {
      const endIdx = block.indexOf('$$;');
      const fnDef = endIdx === -1 ? block : block.slice(0, endIdx + 3);
      if (fnDef.includes('security definer')) {
        expect(fnDef).toContain("set search_path = ''");
        expect(fnDef).not.toMatch(/\bcurrent_user\b/);
      }
    }
  });

  it('configures strict production security headers in vercel.json and removes unused placeholder page', () => {
    const vercel = JSON.parse(vercelJsonRaw) as {
      headers: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
    };
    const headerMap = new Map(
      vercel.headers.flatMap((rule) =>
        rule.headers.map((h) => [h.key.toLowerCase(), h.value] as const),
      ),
    );

    expect(headerMap.get('x-content-type-options')).toBe('nosniff');
    expect(headerMap.get('x-frame-options')).toBe('DENY');
    expect(headerMap.get('referrer-policy')).toBe('no-referrer');
    expect(headerMap.get('x-permitted-cross-domain-policies')).toBe('none');
    expect(headerMap.get('strict-transport-security')).toContain(
      'max-age=63072000',
    );
    expect(headerMap.get('permissions-policy')).toContain('camera=()');

    const csp = headerMap.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain('https://*.supabase.co');
    expect(csp).toContain('wss://*.supabase.co');

    expect(Object.keys(DEAD_PLACEHOLDER_MATCHES)).toHaveLength(0);
  });
});
