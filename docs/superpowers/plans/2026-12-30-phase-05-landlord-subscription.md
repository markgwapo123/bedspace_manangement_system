# Phase 05 — Landlord Profile, Settings & Subscription Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver the live Landlord Dashboard KPIs & announcements feed, the Landlord Subscription Center (accessible even when expired/disabled, showing trial/period countdown & transaction history), Landlord Business/Personal Profile & Password Settings, and the server-side subscription expiration job RPC.

**Architecture:**
- `supabase/migrations/20261230000008_phase5_landlord_dashboard_and_subscription.sql`:
  - `public.landlord_get_dashboard_summary()`: single landlord-scoped aggregated KPI query (`SECURITY DEFINER`, `SET search_path = ''`, checks `current_landlord_id()` and `current_landlord_has_active_subscription()`).
  - `public.landlord_update_profile(...)`: validates lengths & IANA timezone against `pg_catalog.pg_timezone_names`, updates own `landlord_profiles`, and writes `LANDLORD_PROFILE_UPDATED` to `audit_logs`.
  - `public.expire_overdue_subscriptions()`: server/cron-only RPC (`service_role`/`postgres`) that marks expired `TRIAL`/`ACTIVE` subscriptions as `EXPIRED` with `expired_at = now()` and logs each transition without touching business records.
- `src/types/landlord.ts` & `src/lib/landlord.ts`: validators, countdown math, parsers, and sanitized Supabase wrappers.
- `src/pages/landlord/{LandlordDashboardPage,LandlordSubscriptionPage,LandlordSettingsPage}.tsx` wired into `src/App.tsx`.

**Tech Stack:** PostgreSQL 15+ (Supabase), React 19, TypeScript 5, React Router v7, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- Landlord RPCs MUST derive `landlord_id` strictly from `public.current_landlord_id()` (never accept client-supplied `landlord_id`) and enforce `public.current_landlord_has_active_subscription()`.
- `expire_overdue_subscriptions()` MUST be revoked from `PUBLIC, anon, authenticated` and granted ONLY to `service_role`.
- Frontend countdowns are clearly informational only; backend RLS & RPCs remain authoritative.
- Expired/disabled landlords retain access to `/landlord/subscription` to inspect status, view their own transaction history, and click Refresh Status after admin reactivation.
- Zero raw error/SQL leakage (`toSafeErrorMessage`), accessible responsive layouts across 360px+ screens.

## Review Focus

1. Client-supplied `landlord_id` or cross-landlord data leak -> neither `landlord_get_dashboard_summary` nor `landlord_update_profile` accepts a `landlord_id` parameter.
2. Expired landlord calling `landlord_get_dashboard_summary` or `landlord_update_profile` -> both reject with `42501`.
3. Invalid IANA timezone submitted to `landlord_update_profile` -> rejected with `22023` via `pg_catalog.pg_timezone_names` check.
4. `expire_overdue_subscriptions()` invoked by an `authenticated` user -> blocked at PostgreSQL `EXECUTE` privilege level (`REVOKE ALL ... FROM public, anon, authenticated`).
5. Live overdue bill count in `landlord_get_dashboard_summary()` -> calculated using current date in the landlord's configured timezone (`(now() at time zone v_tz)::date`), not UTC.

---

### Task 1: TDD Tests for Phase 05 SQL, Helpers, and Core Pages

**Files:**
- Create: `src/test/phase5-landlord-migration.test.ts`
- Create: `src/lib/landlord.test.ts`
- Create: `src/pages/landlord/LandlordDashboardPage.test.tsx`
- Create: `src/pages/landlord/LandlordSubscriptionPage.test.tsx`

### Task 2: Phase 05 PostgreSQL RPC Migration (`000008`) & DB Types

**Files:**
- Create: `supabase/migrations/20261230000008_phase5_landlord_dashboard_and_subscription.sql`
- Modify: `src/types/database.ts`

### Task 3: Landlord Types, Validators & Service

**Files:**
- Create: `src/types/landlord.ts`
- Create: `src/lib/landlord.ts`

### Task 4: Responsive Landlord Dashboard, Subscription & Settings Pages

**Files:**
- Create: `src/pages/landlord/LandlordDashboardPage.tsx`
- Create: `src/pages/landlord/LandlordSubscriptionPage.tsx`
- Create: `src/pages/landlord/LandlordSettingsPage.tsx`
- Modify: `src/App.tsx`
