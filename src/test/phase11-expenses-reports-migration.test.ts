import { describe, expect, it } from 'vitest';
import expensesSql from '../../supabase/migrations/20261230000014_phase11_expenses_reports.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 11 Expenses & Operational Reports migration (000014)', () => {
  const norm = normalizeSql(expensesSql);

  it('drops direct landlord INSERT/UPDATE policies and revokes INSERT/UPDATE table grants on expenses', () => {
    expect(norm).toContain(
      'drop policy if exists "landlord_insert_expenses" on public.expenses',
    );
    expect(norm).toContain(
      'drop policy if exists "landlord_update_expenses" on public.expenses',
    );
    expect(norm).toContain(
      'revoke insert, update on table public.expenses from authenticated',
    );
  });

  it('defines all 4 hardened SECURITY DEFINER RPCs with empty search_path and zero current_user checks', () => {
    const expectedFns = [
      'public.landlord_list_expenses(',
      'public.landlord_save_expense(',
      'public.landlord_void_expense(',
      'public.landlord_get_operational_report(',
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
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces receipt path ownership, void-expense immutability, finite money bounds, and net-income report math', () => {
    const saveFn =
      norm
        .split('create or replace function public.landlord_save_expense')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(saveFn).toContain('round(p_amount, 2) <> p_amount');
    expect(saveFn).toContain("v_landlord_id::text || '/'");
    expect(saveFn).toContain('voided expenses cannot be edited');

    const reportFn =
      norm
        .split('create or replace function public.landlord_get_operational_report')[1]
        ?.split('create or replace function ')[0] ?? '';
    expect(reportFn).toContain('payment_allocations');
    expect(reportFn).toContain('is_void = false');
    expect(reportFn).toContain('generate_series');
    expect(reportFn).toContain('net_income');
    expect(reportFn).toContain("'general_expenses'");
    expect(reportFn).toContain('greatest(0,');
    expect(reportFn).toContain('p_start_date::timestamp');
    expect(reportFn).toContain('group by lower(e.category)');
    expect(reportFn).toContain('group by r.id, r.property_id, r.capacity, r.is_under_maintenance');
    expect(reportFn).toContain('group by t.id, t.full_name, cur_p.name, r.room_number');

    expect(norm).toContain('array_length(storage.foldername(name), 1) = 1');
    expect(norm).toContain('on conflict (id) do update set');
  });

  it('revokes public/anon execute and grants authenticated execute on all 4 RPCs', () => {
    expect(norm).toContain(
      'revoke all on function public.landlord_list_expenses(uuid, date, date, boolean) from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_list_expenses(uuid, date, date, boolean) to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.landlord_save_expense(uuid, uuid, text, text, numeric, date, text) from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_save_expense(uuid, uuid, text, text, numeric, date, text) to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.landlord_void_expense(uuid, text) from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_void_expense(uuid, text) to authenticated;',
    );
    expect(norm).toContain(
      'revoke all on function public.landlord_get_operational_report(date, date, uuid) from public, anon;',
    );
    expect(norm).toContain(
      'grant execute on function public.landlord_get_operational_report(date, date, uuid) to authenticated;',
    );
  });
});
