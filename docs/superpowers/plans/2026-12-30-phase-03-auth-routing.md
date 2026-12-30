# Phase 03 — Authentication, Role Routing & Guards (plus Doc 2 Flow Alignment)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Align the Phase 02 schema with `BoardMate_Landlord_and_Tenant_System_Flow.pdf` (Doc 2) via an additive migration, add secure database RPCs for Landlord registration (with one-calendar-month trial) and auth context loading, and build responsive Login, Landlord Registration, AuthContext, role-based shells, and route guards.

**Architecture:**
- `20261230000004_phase2_flow_alignment.sql`: additive columns for `properties` (contact info & image URLs), `rooms` (`description`, `is_under_maintenance`), `tenants` (`address`, `rent_due_day`), `rental_bills` (`base_rent`, `adjustments`), and `expenses` (`receipt_path`), plus updated bill-mutation trigger guard.
- `20261230000005_phase3_auth_onboarding.sql`: `SECURITY DEFINER` RPCs (`register_landlord_profile`, `get_my_auth_context`, `touch_last_login`) with `SET search_path = ''`, calendar-month trial arithmetic (`interval '1 month'` in landlord timezone), idempotency preventing trial reset, and audit logging.
- Frontend: `src/lib/auth.ts`, `src/contexts/AuthContext.tsx`, `src/components/auth/RouteGuards.tsx`, `src/components/layout/RoleShell.tsx`, `src/pages/auth/{LoginPage,RegisterLandlordPage,AccountStatusPage}.tsx`, and role-scoped routes in `src/App.tsx`.

**Tech Stack:** PostgreSQL 15+ (Supabase), React 19, TypeScript 5, React Router v7, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- No public tenant registration; registration creates `LANDLORD` role only (hardcoded in DB RPC, never trusted from client input).
- One-calendar-month trial calculated via PostgreSQL `interval '1 month'` in the landlord's timezone (never fixed 30 days) and idempotent so repeat calls cannot reset or extend a trial.
- No open redirects in post-login navigation (`sanitizeRedirectPath` allows single-leading-slash relative paths only).
- Suspended/disabled accounts and expired landlord subscriptions are blocked both at RLS (Phase 02) and UI route guards (Phase 03), while tenants of expired landlords keep read-only portal access with a service-unavailable notice.
- All errors sanitized through `toSafeErrorMessage`; never leak SQL internals, stack traces, or tokens.
- Responsive across mobile (360px+), tablet, and desktop with accessible forms and mobile drawer focus management.

## Review Focus

1. Privilege escalation or trial reset via `register_landlord_profile` -> RPC must hardcode `role = 'LANDLORD'`, reject if user already exists with another role, and return existing trial without resetting dates on repeat calls.
2. Open redirect via `/login` `location.state.from` or query param -> must reject `//evil.com`, `https://evil.com`, `/\evil.com`, and fall back to role home.
3. Suspended/disabled user login -> `get_my_auth_context()` returns `account_status`, and route guards block portal access with a Sign Out screen.
4. Expired landlord vs tenant of expired landlord -> expired landlord is locked out of management routes (can still view `/landlord/subscription` & Sign Out); tenant keeps read-only portal routes with a clear service-unavailable banner.
5. Email-confirmation-enabled Supabase project -> `registerLandlord` gracefully informs user to verify email when `session` is null, and `AuthContext` completes onboarding cleanly on first verified sign-in.

---

### Task 1: TDD Tests for Alignment & Auth Migrations, Auth Helpers, and Route Guards

**Files:**
- Create: `src/test/phase3-auth-migrations.test.ts`
- Create: `src/lib/auth.test.ts`
- Create: `src/components/auth/RouteGuards.test.tsx`

### Task 2: SQL Migrations (`000004` Alignment & `000005` Auth Onboarding) + Database Types

**Files:**
- Create: `supabase/migrations/20261230000004_phase2_flow_alignment.sql`
- Create: `supabase/migrations/20261230000005_phase3_auth_onboarding.sql`
- Modify: `src/types/database.ts`

### Task 3: Auth Helpers, Safe Redirects & AuthContext

**Files:**
- Create: `src/types/auth.ts`
- Create: `src/lib/auth.ts`
- Modify: `src/lib/errors.ts`, `src/lib/errors.test.ts`
- Create: `src/contexts/AuthContext.tsx`

### Task 4: Responsive RoleShell, Route Guards, Auth Pages & Routing

**Files:**
- Create: `src/components/layout/RoleShell.tsx`
- Create: `src/components/auth/RouteGuards.tsx`
- Create: `src/pages/auth/LoginPage.tsx`
- Create: `src/pages/auth/RegisterLandlordPage.tsx`
- Create: `src/pages/auth/AccountStatusPage.tsx`
- Create: `src/pages/portal/PortalPlaceholderPage.tsx`
- Modify: `src/App.tsx`, `src/App.test.tsx`
