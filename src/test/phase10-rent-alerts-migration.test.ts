import { describe, expect, it } from 'vitest';
import alertsSql from '../../supabase/migrations/20261230000013_phase10_rent_alerts.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 10 Rent Alert & Reminder Engine migration (000013)', () => {
  const norm = normalizeSql(alertsSql);

  it('drops direct INSERT/UPDATE policies and revokes INSERT/UPDATE table grants on notifications', () => {
    expect(norm).toContain(
      'drop policy if exists "landlord_insert_manual_notifications" on public.notifications',
    );
    expect(norm).toContain(
      'drop policy if exists "tenant_mark_own_notifications_read" on public.notifications',
    );
    expect(norm).toContain(
      'revoke insert, update on table public.notifications from authenticated',
    );
  });

  it('defines all 6 hardened SECURITY DEFINER RPCs with empty search_path and zero current_user checks', () => {
    const expectedFns = [
      'public.run_daily_rent_reminders(',
      'public.landlord_run_due_reminders(',
      'public.landlord_list_notifications(',
      'public.landlord_send_manual_alert(',
      'public.tenant_list_notifications(',
      'public.tenant_mark_notifications_read(',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    expect(norm).not.toContain('p_landlord_id');

    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(6);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces idempotency keys, timezone-aware 5d/due/overdue rules, and service_role-only global cron RPC', () => {
    expect(norm).toContain("'upcoming_5d:'");
    expect(norm).toContain("'due_today:'");
    expect(norm).toContain("'overdue_daily:'");
    expect(norm).toContain('on conflict (idempotency_key) do nothing');
    expect(norm).toContain('for update of b skip locked');
    expect(norm).toContain('for share of b, t skip locked');
    expect(norm).toContain('exception when insufficient_privilege');
    expect(norm).toContain("case when b.status = 'void' then null else b.balance end as bill_balance");
    expect(norm).toContain(
      'revoke all on function public.run_daily_rent_reminders() from public, anon, authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.run_daily_rent_reminders() to service_role;',
    );

    const sweepFn =
      norm
        .split('create or replace function public.landlord_run_due_reminders')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(sweepFn).toContain('for share of b, t skip locked');
    expect(sweepFn).toContain('(v_upcoming_5d + v_due_today + v_overdue_daily + v_marked_overdue) > 0');
  });

  it('grants authenticated execute on landlord and tenant alert RPCs and enforces read-only gate on mark-as-read', () => {
    expect(norm).toContain(
      'grant execute on function public.landlord_run_due_reminders() to authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_list_notifications(uuid, public.notification_type) to authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_send_manual_alert(uuid, text, text, uuid) to authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_list_notifications() to authenticated;',
    );
    expect(norm).toContain(
      'grant execute on function public.tenant_mark_notifications_read(uuid) to authenticated;',
    );

    const markFn =
      norm.split(
        'create or replace function public.tenant_mark_notifications_read',
      )[1] ?? '';
    expect(markFn).toContain('current_active_tenant_id()');
    expect(markFn).toContain('current_tenant_landlord_has_active_subscription()');
    expect(markFn).toContain('public.current_user_tenant_ids()');
  });
});
