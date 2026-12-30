import { describe, expect, it } from 'vitest';
import billingSql from '../../supabase/migrations/20261230000011_phase8_billing_payments.sql?raw';

function normalizeSql(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

describe('Phase 08 Billing & Payment Allocations migration (000011)', () => {
  const norm = normalizeSql(billingSql);

  it('drops direct landlord INSERT/UPDATE policies and revokes table grants on rental_bills', () => {
    expect(norm).toContain('drop policy if exists "landlord_insert_rental_bills" on public.rental_bills');
    expect(norm).toContain('drop policy if exists "landlord_update_rental_bills" on public.rental_bills');
    expect(norm).toContain('revoke insert, update on table public.rental_bills from authenticated');
  });

  it('defines all 7 hardened SECURITY DEFINER RPCs with empty search_path and zero current_user checks', () => {
    const expectedFns = [
      'public.landlord_list_bills(',
      'public.landlord_create_bill(',
      'public.landlord_generate_monthly_bills(',
      'public.landlord_void_bill(',
      'public.landlord_list_payments(',
      'public.landlord_record_payment(',
      'public.landlord_reverse_payment(',
    ];

    for (const fn of expectedFns) {
      expect(norm).toContain(`function ${fn}`);
    }

    expect(norm).not.toContain('p_landlord_id');

    const blocks = norm.split('create or replace function ').slice(1);
    expect(blocks.length).toBe(7);
    for (const block of blocks) {
      expect(block).toContain('security definer');
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/\bcurrent_user\b/);
    }
  });

  it('enforces deterministic bill locking, allocation conservation, non-negative balances, and immutable reversals', () => {
    const payFn = norm.split('create or replace function public.landlord_record_payment')[1]?.split('create or replace function ')[0] ?? '';
    expect(payFn).toContain('order by b.id asc for update');
    expect(payFn).toContain('array_agg(locked.id)');
    expect(payFn).toContain('b.id = any(v_locked_bill_ids)');
    expect(payFn).toContain('v_remaining <> 0');
    expect(payFn).toContain('v_alloc_sum numeric := 0');
    expect(payFn).toContain('v_total_open numeric');
    expect(payFn).toContain('payment amount exceeds');
    expect(payFn).toContain('duplicate bill');
    expect(payFn).toContain("'payment_recorded'");

    const genFn = norm.split('create or replace function public.landlord_generate_monthly_bills')[1]?.split('create or replace function ')[0] ?? '';
    expect(genFn).toContain("on conflict (tenant_id, billing_period_start, billing_period_end) where (status <> 'void') do nothing");
    expect(genFn).toContain('selected property is not available');

    const revFn = norm.split('create or replace function public.landlord_reverse_payment')[1]?.split('create or replace function ')[0] ?? '';
    expect(revFn).toContain('order by b.id asc for update');
    expect(revFn).toContain('is_reversal');
    expect(revFn).toContain('reverses_payment_id');
    expect(revFn).toContain("'payment_reversed'");
  });

  it('revokes public/anon execute and grants authenticated execute on all 7 RPCs', () => {
    expect(norm).toContain('revoke all on function public.landlord_list_bills(uuid, uuid) from public, anon;');
    expect(norm).toContain('grant execute on function public.landlord_list_bills(uuid, uuid) to authenticated;');
    expect(norm).toContain('revoke all on function public.landlord_record_payment(uuid, numeric, date, public.payment_method, text, text, jsonb) from public, anon;');
    expect(norm).toContain('grant execute on function public.landlord_record_payment(uuid, numeric, date, public.payment_method, text, text, jsonb) to authenticated;');
    expect(norm).toContain('revoke all on function public.landlord_reverse_payment(uuid, text) from public, anon;');
    expect(norm).toContain('grant execute on function public.landlord_reverse_payment(uuid, text) to authenticated;');
  });
});
