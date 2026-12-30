# Phase 08: Billing & Payment Allocations Implementation Plan

**Goal:** Deliver ACID monthly rent billing, batch bill generation, atomic multi-bill payment allocation (auto-FIFO + manual), and immutable payment reversals with timezone-aware overdue derivation.

## Global Constraints
- Drop direct landlord `INSERT`/`UPDATE` policies and revoke `INSERT, UPDATE` grants on `rental_bills` so all billing writes go through audited `SECURITY DEFINER` RPCs (`payments` and `payment_allocations` are already RPC-only).
- Zero client-supplied `landlord_id`; derive strictly from `public.current_landlord_id()` + `public.current_landlord_has_active_subscription()`.
- All `SECURITY DEFINER` RPCs use `SET search_path = ''` and never inspect `current_user`.
- Strict lock ordering on payment & reversal RPCs: `tenants FOR SHARE` → target `rental_bills ORDER BY id ASC FOR UPDATE` → `payments FOR UPDATE` (on reversal).
- Strict money bounds in SQL (`between` + `round(x, 2) = x` to block `NaN`/`Infinity`/overflow/>2 decimals) and IEEE-754-safe JS checks (`Number(x.toFixed(2)) === x`).
- Never hard-delete bills or payments; corrections use `VOID` (unpaid bills only) and negative reversal records (`is_reversal = true`, `reverses_payment_id`) with mandatory reasons and audit logs.
- Derive `effective_status` and `days_overdue` using property IANA timezone (`pg_timezone_names` fallback `'Asia/Manila'`).

## Tasks
1. Write RED tests for SQL migration invariants, billing/FIFO validators & parsers, `LandlordBillingPage`, and `LandlordPaymentsPage`.
2. Create `supabase/migrations/20261230000011_phase8_billing_payments.sql` (7 RPCs + grant/policy hardening).
3. Update `src/types/database.ts`, `src/lib/errors.ts`; create `src/types/billing.ts` and `src/lib/billing.ts`.
4. Build `src/pages/landlord/LandlordBillingPage.tsx` and `src/pages/landlord/LandlordPaymentsPage.tsx`; wire routes in `src/App.tsx`.
5. Run `npm test`, `npm run typecheck`, `npm run build`, dispatch fresh `research` security reviewer, fix all Critical/Important findings via TDD, re-verify, and commit.

## Review Focus
- Atomic multi-bill conservation (`sum(allocations) = payment.amount`, non-negative balances, no duplicate `bill_id`s in manual allocation payload).
- Lock ordering & deadlock freedom between `landlord_record_payment`, `landlord_reverse_payment`, and `landlord_void_bill`.
- Double-reversal prevention, reversing-a-reversal block, voiding-paid-bill block, and `rental_bills_status_payment_coherent` constraint compliance across all transitions.
- Timezone-aware overdue calculation and batch month-end due-day clamping (e.g., due day 31 in February).
