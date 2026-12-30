# Phase 11: Expenses & Operational Reports Implementation Plan

**Goal:** Deliver RPC-enforced operating expense tracking (with optional private receipt storage) and landlord operational reports covering rent billed, collections, outstanding balances, room occupancy, expense categories, monthly cashflow, and net income.

## Global Constraints
- Drop direct `landlord_insert_expenses` / `landlord_update_expenses` policies and revoke `INSERT, UPDATE` table grants on `public.expenses` from `authenticated`.
- All 4 RPCs use `SECURITY DEFINER`, `SET search_path = ''`, never inspect `current_user`, derive `landlord_id` strictly from `public.current_landlord_id()`, and enforce `public.current_landlord_has_active_subscription()`.
- Strict money bounds in SQL (`between 0.01 and 9999999999.99` + `round(x, 2) = x`) and IEEE-754-safe JS checks (`Number(x.toFixed(2)) === x`).
- Never hard-delete expenses; soft-void via `is_void = true` with audit trail (`EXPENSE_VOIDED`), and block editing voided expenses.
- Private receipt storage (`expense-receipts`): `receipt_path` strictly validated to start with `<landlord_id>/`, no path traversal (`..`), and viewed only via short-lived signed URLs.
- Report collections aggregate from `payment_allocations` (so negative reversals automatically net out and property filters stay exact).

## Tasks
1. Write RED tests for Phase 11 SQL migration, `src/lib/expensesReports.ts` validators/parsers/CSV helper, `LandlordExpensesPage`, and `LandlordReportsPage`.
2. Create `supabase/migrations/20261230000014_phase11_expenses_reports.sql` (4 RPCs + expense grant/policy tightening + optional private storage bucket/policies).
3. Update `src/types/database.ts`, `src/lib/errors.ts`; create `src/types/expensesReports.ts` and `src/lib/expensesReports.ts`.
4. Build `LandlordExpensesPage.tsx` and `LandlordReportsPage.tsx`; wire `/landlord/expenses` and `/landlord/reports` in `src/App.tsx`.
5. Run `npm test`, `npm run typecheck`, `npm run build`, dispatch fresh `research` security reviewer, fix all Critical/Important findings via TDD, re-verify, and commit.

## Review Focus
- Cross-landlord isolation on `property_id`, `receipt_path`, and private storage RLS policies.
- Financial accuracy: voided bills/expenses excluded, negative payment reversals netted out, property-filtered collections exact, integer-cent client totals, CSV formula-injection neutralization (`=`, `+`, `-`, `@`).
- Date-range bounds (max 5 years, `end >= start`), strict calendar date validation, and modal accessibility.
