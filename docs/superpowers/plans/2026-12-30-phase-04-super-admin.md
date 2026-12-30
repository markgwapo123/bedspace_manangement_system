# Phase 04 — Super Admin Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver the complete, secure, responsive Super Admin Portal covering Platform Dashboard, Landlord Monitoring, Manual Subscription Activation/Reactivation/Disable (with calendar-month arithmetic & transaction/audit trails), Properties & Tenants Monitoring, Platform Transactions, Announcements, Audit Logs, Reports, and Admin Settings.

**Architecture:**
- `supabase/migrations/20261230000006_phase4_super_admin_rpcs.sql`: 5 `SECURITY DEFINER` RPCs gated strictly by `public.is_super_admin()` (`SET search_path = ''`, zero `current_user` checks, per-landlord advisory locks, immutable `platform_transactions` & `audit_logs` inserts, and self-lockout prevention).
- `src/types/admin.ts` & `src/lib/admin.ts`: strict input validators, payload parsers, and sanitized Supabase calls.
- `src/pages/admin/*`: responsive mobile-first pages wired into `/admin/*` inside `src/App.tsx`.

**Tech Stack:** PostgreSQL 15+ (Supabase), React 19, TypeScript 5, React Router v7, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- Every Super Admin RPC MUST verify `public.is_super_admin()` on entry and raise `42501` otherwise.
- Subscription activation MUST use calendar-month arithmetic (`interval '1 month' * p_months` in the landlord's timezone), preserve all existing records on disable/reactivation, and record both a `platform_transactions` row and an `audit_logs` entry atomically.
- Super Admin MUST NOT be able to suspend/disable their own account (`p_user_id = auth.uid()`).
- Zero raw SQL or stack trace leakage in UI (`toSafeErrorMessage` allowlist).
- Mobile-first responsive tables/cards (no horizontal page overflow on 360px phones).

## Review Focus

1. Non-Super-Admin calling any `admin_*` RPC -> must fail immediately with `42501` before reading or mutating any data.
2. Super Admin attempting to disable/suspend their own `auth.uid()` -> rejected with `22023`.
3. Concurrent subscription activation for the same landlord -> serialized via `pg_advisory_xact_lock`, preventing duplicate transactions or miscalculated extension periods.
4. Extending an already-active paid subscription vs activating/reactivating an expired/trial one -> active extends from `current_period_ends_at` (`RENEWAL`); trial/expired/disabled starts from `now()` (`ACTIVATION` / `REACTIVATION`).
5. Announcement form & modal UX -> accessible labels, validation errors shown inline, Escape closes modal, sanitized error handling on failure.

---

### Task 1: TDD Tests for Phase 04 SQL, Helpers, and Core Pages

**Files:**
- Create: `src/test/phase4-admin-migration.test.ts`
- Create: `src/lib/admin.test.ts`
- Create: `src/pages/admin/AdminDashboardPage.test.tsx`
- Create: `src/pages/admin/AdminLandlordsPage.test.tsx`

### Task 2: Phase 04 PostgreSQL RPC Migration (`20261230000006_phase4_super_admin_rpcs.sql`) & DB Types

**Files:**
- Create: `supabase/migrations/20261230000006_phase4_super_admin_rpcs.sql`
- Modify: `src/types/database.ts`

### Task 3: Admin Types, Validators & Supabase Data Service

**Files:**
- Create: `src/types/admin.ts`
- Create: `src/lib/admin.ts`

### Task 4: Responsive Super Admin Portal Pages & Routing

**Files:**
- Create: `src/pages/admin/AdminDashboardPage.tsx`
- Create: `src/pages/admin/AdminLandlordsPage.tsx`
- Create: `src/pages/admin/AdminMonitoringPage.tsx`
- Create: `src/pages/admin/AdminTransactionsPage.tsx`
- Create: `src/pages/admin/AdminAnnouncementsPage.tsx`
- Create: `src/pages/admin/AdminAuditLogsPage.tsx`
- Create: `src/pages/admin/AdminReportsPage.tsx`
- Create: `src/pages/admin/AdminSettingsPage.tsx`
- Modify: `src/App.tsx`
