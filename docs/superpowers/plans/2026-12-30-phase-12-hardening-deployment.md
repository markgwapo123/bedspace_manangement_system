# Phase 12: Security Hardening, Responsive QA & Production Deployment

> **For agentic workers:** Execute task-by-task inline with TDD (RED → GREEN → full suite) and finish with one fresh whole-diff verification audit.

**Goal:** Close every remaining security, isolation, lock-order, accessibility, responsive, and deployment-readiness gap across BoardMate (Phases 01–11) and ship a production-ready release with a complete deployment runbook.

**Architecture:** One final hardening SQL migration (`20261230000015_phase12_security_hardening.sql`) revokes all remaining unused direct PostgREST write/select grants & policies, routes announcement mutations through audited `SECURITY DEFINER` RPCs, fixes the `accept_tenant_invitation()` retry lock-order bug, adds guarded `pg_cron` scheduling for `expire_overdue_subscriptions()`, aligns dashboard overdue timezone evaluation to property timezones, and bounds `public.users` self-updates. On the frontend, strict `Content-Security-Policy` + `Referrer-Policy: no-referrer` headers are added in `vercel.json`, an `AppErrorBoundary` guards the React tree, dead/stale Phase 01 scaffolding is cleaned up, and `useModalFocus`, skip-to-content links, `<main>` landmarks, ARIA labels, and 40px icon touch targets are standardized across all portals.

**Tech Stack:** React 19, Vite 6, TypeScript 5, Tailwind CSS v4, PostgreSQL 15+, Supabase, Vitest, Testing Library, Vercel.

**Spec:** Whole-Project Security, Isolation, Responsive & Production-Readiness Audit (Phases 01–11) + `BoardMate_Final_System_Architecture.pdf`.

## Global Constraints
- Every `public` table MUST keep `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
- Every `SECURITY DEFINER` function MUST set `search_path = ''`, NEVER inspect `current_user`, derive actor/tenant identity from `auth.uid()` / zero-arg helpers, and have `REVOKE ALL FROM PUBLIC` + explicit `GRANT EXECUTE`.
- Optional Supabase platform SQL (`pg_cron`) MUST be wrapped in `exception when insufficient_privilege or ...` so migrations never fail on hosted SQL Editor.
- Zero raw SQL/stack traces in UI; strict `service_role` guard in `env.ts`; zero `.map` source maps in `dist/`.
- Every interactive modal/drawer traps keyboard focus, closes cleanly on `Escape`, and restores focus on close; all icon-only action buttons meet >= 40px (`min-h-10 min-w-10`) mobile touch target size.

## Review Focus
1. **Direct PostgREST bypass on governance/financial tables:** Authenticated clients attempting direct `INSERT`/`UPDATE`/`DELETE` on `subscriptions`, `platform_transactions`, `landlord_profiles`, `announcements`, or `SELECT` on `invitations` must be blocked at both GRANT and RLS levels.
2. **Lock-order deadlock in `accept_tenant_invitation()`:** Concurrent room reassignment while accepting an invitation must fail fast with SQLSTATE `40001` instead of re-acquiring `rooms` while holding `tenants`.
3. **CSP & Referrer header enforcement:** `vercel.json` must block inline scripts (`script-src 'self'`), framing (`frame-ancestors 'none'`), and token leakage (`Referrer-Policy: no-referrer`) while permitting Supabase HTTPS/WSS connections.
4. **Uncaught render crash:** A throwing child inside `<AppRoutes />` must render a safe recovery screen with reload action and zero stack-trace details.
5. **Keyboard & mobile accessibility:** Every modal and mobile navigation drawer traps Tab/Shift+Tab (including when focus leaves the dialog), portal/public shells provide skip-to-content links targeting `#main-content`, standalone auth/status screens expose a `<main>` landmark, and admin search inputs have accessible labels.

---

### Task 1: Hardening SQL Migration (`000015`) & Cross-Migration Security Invariant Suite
**Files:**
- Create: `supabase/migrations/20261230000015_phase12_security_hardening.sql`
- Modify: `src/types/database.ts`, `src/lib/admin.ts`, `src/lib/errors.ts`, `src/pages/admin/AdminAnnouncementsPage.tsx`
- Test: `src/test/phase12-security-hardening.test.ts`, `src/lib/admin.test.ts`

### Task 2: HTTP Security Headers, `AppErrorBoundary` & Dead/Stale Phase 01 Cleanup
**Files:**
- Modify: `vercel.json`, `src/App.tsx`, `src/components/layout/AppShell.tsx`, `src/pages/OverviewPage.tsx`, `src/pages/NotFoundPage.tsx`, `src/App.test.tsx`
- Create: `src/components/AppErrorBoundary.tsx`, `src/components/AppErrorBoundary.test.tsx`
- Delete: `src/pages/portal/PortalPlaceholderPage.tsx`

### Task 3: Accessibility & Responsive QA Hardening
**Files:**
- Modify: `src/hooks/useModalFocus.ts`, `src/components/layout/RoleShell.tsx`, `src/components/layout/AppShell.tsx`
- Modify: `src/pages/admin/AdminLandlordsPage.tsx`, `src/pages/admin/AdminAuditLogsPage.tsx`, `src/pages/admin/AdminMonitoringPage.tsx`, `src/pages/admin/AdminAnnouncementsPage.tsx`
- Modify: `src/pages/landlord/LandlordPropertiesPage.tsx`, `src/pages/landlord/LandlordRoomsPage.tsx`, `src/pages/landlord/LandlordTenantsPage.tsx`, `src/pages/landlord/LandlordBillingPage.tsx`, `src/pages/landlord/LandlordPaymentsPage.tsx`, `src/pages/landlord/LandlordAlertsPage.tsx`, `src/pages/landlord/LandlordExpensesPage.tsx`
- Modify: `src/pages/auth/LoginPage.tsx`, `src/pages/auth/RegisterLandlordPage.tsx`, `src/pages/auth/ActivateTenantPage.tsx`, `src/pages/auth/AccountStatusPage.tsx`, `src/components/auth/RouteGuards.tsx`
- Test: `src/hooks/useModalFocus.test.tsx`, `src/components/layout/AppShell.test.tsx`

### Task 4: Production Deployment Guide (`docs/DEPLOYMENT.md`)
**Files:**
- Create: `docs/DEPLOYMENT.md`

### Task 5: Full Verification, Fresh Phase 12 Review & Commit
- Run `npm test`, `npm run typecheck`, `npm run build`, verify zero `.map` files in `dist/`.
- Run fresh `research` subagent review of Phase 12 diff, fix any findings via TDD, re-verify, and commit Phase 12 on `main`.
