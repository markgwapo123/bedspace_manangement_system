# Phase 02 — Database Schema & Row Level Security (RLS) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Define all 15 normalized PostgreSQL tables, domain enums, composite multi-tenant foreign keys, indexes, column-guard triggers, strict Row Level Security (RLS) policies, and matching TypeScript `Database` types for BoardMate.

**Architecture:** Split into two sequential, idempotent-order Supabase migrations:
1. `20261230000002_phase2_schema.sql` — enums, 15 tables, composite `(id, landlord_id)` FKs preventing cross-tenant references, generated `balance` column on `rental_bills`, reversal integrity checks on `payments`, normalized unique email index, and `updated_at` + column-mutation guard triggers.
2. `20261230000003_phase2_rls.sql` — zero-parameter `SECURITY DEFINER` identity/subscription helpers (`SET search_path = ''`), `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 15 tables, `REVOKE ALL` from `anon`, strict role/ownership/subscription RLS policies, and `write_audit_log` internal helper.

**Tech Stack:** PostgreSQL 15+ (Supabase), TypeScript 5, `@supabase/supabase-js`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- All 15 tables MUST enable AND force Row Level Security (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`).
- `anon` MUST have zero table privileges across all 15 tables.
- No cross-tenant FK possible: landlord-owned child tables use composite `(parent_id, landlord_id)` FKs.
- No role/account escalation: non-Super-Admin users cannot modify `users.role`, `users.account_status`, or `users.email_verified_at`.
- Financial & audit immutability: no `DELETE` on `rental_bills`, `payments`, `payment_allocations`, `platform_transactions`, `audit_logs`; no `UPDATE` on `payments`, `payment_allocations`, `platform_transactions`, `audit_logs`.
- Landlord subscription enforcement at DB layer: expired/disabled landlords are blocked from managing properties/rooms/tenants/bills/payments/expenses/notifications while tenants retain permitted read-only access to historical records.
- Every `SECURITY DEFINER` function MUST set `search_path = ''`, revoke from `PUBLIC`, and grant only to intended roles.

## Review Focus

1. RLS infinite recursion on `public.users`, `public.landlord_profiles`, `public.subscriptions`, or `public.tenants` -> helpers MUST be `SECURITY DEFINER` with `SET search_path = ''` and zero arbitrary-ID parameters (no IDOR oracle).
2. Self-privilege escalation -> `users` table must forbid client `INSERT`, forbid self `role`/`account_status` `UPDATE` (trigger + policy), and `subscriptions` must forbid landlord writes.
3. Cross-tenant reference injection -> composite foreign keys `(property_id, landlord_id)`, `(room_id, property_id, landlord_id)`, `(tenant_id, landlord_id)`, `(bill_id, landlord_id)`, `(payment_id, landlord_id)` enforce tenant match at the PostgreSQL constraint layer.
4. Tenant modifying notification content -> `BEFORE UPDATE` trigger on `notifications` ensures tenants can only change `read_at` (and only while their landlord subscription is active).
5. Client TypeScript `Database` types -> must stay strictly aligned with migration column names, enums, and nullability so `SupabaseClient<Database>` compiles cleanly under `tsc -b --noEmit`.

---

### Task 1: TDD Schema & RLS Security Invariant Test Suite

**Files:**
- Create: `src/test/phase2-schema-rls.test.ts`

- [ ] **Step 1:** Write failing tests verifying all 15 tables, `ENABLE` + `FORCE` RLS, `anon` revocation, composite FKs, `SECURITY DEFINER` `search_path = ''` hardening, financial/audit immutability, subscription gating, and column-guard triggers.
- [ ] **Step 2:** Run `npx vitest run src/test/phase2-schema-rls.test.ts` -> Expected: FAIL (migration files missing).

### Task 2: PostgreSQL Schema Migration (`20261230000002_phase2_schema.sql`)

**Files:**
- Create: `supabase/migrations/20261230000002_phase2_schema.sql`

- [ ] **Step 1:** Author enums, all 15 tables, constraints, composite FKs, indexes, `set_updated_at()` trigger, and column-guard triggers (`guard_user_profile_update`, `guard_tenant_notification_update`).

### Task 3: PostgreSQL RLS Policies & Security Helpers (`20261230000003_phase2_rls.sql`)

**Files:**
- Create: `supabase/migrations/20261230000003_phase2_rls.sql`

- [ ] **Step 1:** Author `SECURITY DEFINER` helper functions, `write_audit_log`, `REVOKE ALL` from `anon`, `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 15 tables, and complete Super Admin / Landlord / Tenant policies.
- [ ] **Step 2:** Run `npx vitest run src/test/phase2-schema-rls.test.ts` -> Expected: PASS.

### Task 4: Typed `Database` Schema Definitions & Supabase Client Wiring

**Files:**
- Create: `src/types/database.ts`
- Modify: `src/lib/supabase.ts`
- Create: `src/lib/supabase.test.ts`

- [ ] **Step 1:** Write failing test `src/lib/supabase.test.ts` verifying `getSupabaseClient()` returns `null` when env is invalid/forbidden without calling `createClient`.
- [ ] **Step 2:** Run test -> verify behavior, then create `src/types/database.ts` and wire `SupabaseClient<Database>` in `src/lib/supabase.ts`.
- [ ] **Step 3:** Run `npm test`, `npm run typecheck`, `npm run build` -> Expected: ALL PASS.
