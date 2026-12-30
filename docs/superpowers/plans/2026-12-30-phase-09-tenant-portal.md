# Phase 09: Tenant Portal Implementation Plan

**Goal:** Deliver the complete read-only Tenant Portal (`Home`, `My Boarding House`, `My Rent`, `Payment History`, `My Profile`) with strict tenant isolation, zero cross-tenant or landlord-private leakage, and graceful read-only mode when a landlord's subscription is expired or tenancy has ended.

## Global Constraints
- All 4 new SQL RPCs use `SECURITY DEFINER`, `SET search_path = ''`, never inspect `current_user`, and strictly verify `auth.uid()` is an `ACTIVE` `'TENANT'` in `public.users`.
- Zero client-supplied `tenant_id` or `landlord_id`; scope strictly from `auth.uid()`.
- Never expose `landlord_profiles`, `invitations`, `token_hash`, other tenants, or unassigned rooms.
- Historical rent bills, payment history, and allocations remain readable even when `MOVED_OUT` or landlord subscription is expired; `tenant_update_profile` enforces active tenancy + active landlord subscription (read-only otherwise).
- Timezone-aware `effective_status` and `days_overdue` using property IANA timezone (`pg_timezone_names` fallback `'Asia/Manila'`).

## Tasks
1. Write RED tests for Phase 09 SQL migration, `src/lib/tenantPortal.ts` validators/parsers, and the 5 Tenant Portal pages (including read-only and past-tenancy states).
2. Create `supabase/migrations/20261230000012_phase9_tenant_portal.sql` (4 RPCs + explicit `REVOKE`/`GRANT`).
3. Update `src/types/database.ts`, `src/lib/errors.ts`; create `src/types/tenantPortal.ts` and `src/lib/tenantPortal.ts`.
4. Build `TenantHomePage`, `TenantBoardingHousePage`, `TenantRentPage`, `TenantPaymentsPage`, `TenantProfilePage`; wire routes in `src/App.tsx` and chunk split in `vite.config.ts`.
5. Run `npm test`, `npm run typecheck`, `npm run build`, dispatch fresh `research` security reviewer, fix all Critical/Important findings via TDD, re-verify, and commit.

## Review Focus
- Strict tenant isolation (`t.user_id = v_uid`), blocking suspended/disabled/non-tenant callers, and zero landlord-private leakage.
- Read-only behavior when landlord subscription is expired or tenant is `MOVED_OUT` (historical reads work; profile contact writes blocked with clear UI feedback; password change still works).
- Accurate timezone-aware overdue derivation and integer-cent KPI summaries.
