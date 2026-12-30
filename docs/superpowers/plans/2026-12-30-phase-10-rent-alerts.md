# Phase 10: Rent Alert & Reminder Engine Implementation Plan

**Goal:** Deliver an idempotent, timezone-aware rent reminder engine (5-day upcoming, due-today, daily overdue via `pg_cron` + landlord on-demand sweep), one-way manual landlord alerts, and the Tenant Notifications Inbox.

## Global Constraints
- Drop direct `INSERT`/`UPDATE` policies and revoke `INSERT, UPDATE` grants on `public.notifications` from `authenticated` so all alert creation and read-marking pass through audited, validated `SECURITY DEFINER` RPCs.
- All `SECURITY DEFINER` RPCs use `SET search_path = ''` and never inspect `current_user`.
- `run_daily_rent_reminders()` is restricted strictly to `service_role` / `postgres` (revoked from `public`, `anon`, `authenticated`) and safely scheduled via `pg_cron` when the extension is installed.
- Idempotency keys (`UPCOMING_5D:<bill_id>:<due_date>`, `DUE_TODAY:<bill_id>:<due_date>`, `OVERDUE_DAILY:<bill_id>:<local_today>`) + `ON CONFLICT (idempotency_key) DO NOTHING` guarantee zero duplicate reminders across re-runs and hourly cron ticks.
- Active-landlord + active-subscription + active-tenant + active-property gating prevents sending reminders for expired/suspended landlords or moved-out tenants.
- Tenants only see `status = 'SENT'` notifications; marking read is gated to active tenancy + active landlord subscription.

## Tasks
1. Write RED tests for Phase 10 SQL migration, `src/lib/notifications.ts`, `LandlordAlertsPage`, and `TenantNotificationsPage`.
2. Create `supabase/migrations/20261230000013_phase10_rent_alerts.sql` (6 RPCs + optional `pg_cron` registration + grant/policy tightening).
3. Update `src/types/database.ts`, `src/lib/errors.ts`; create `src/types/notifications.ts` and `src/lib/notifications.ts`.
4. Build `LandlordAlertsPage.tsx` and `TenantNotificationsPage.tsx`; wire `/landlord/alerts` and `/tenant/notifications` in `src/App.tsx`.
5. Run `npm test`, `npm run typecheck`, `npm run build`, dispatch fresh `research` security reviewer, fix all Critical/Important findings via TDD, re-verify, and commit.

## Review Focus
- Idempotency key uniqueness and zero duplicate alerts between `run_daily_rent_reminders()` and `landlord_run_due_reminders()`.
- Timezone correctness (`pg_timezone_names` fallback `'Asia/Manila'`) and locking discipline (`FOR UPDATE SKIP LOCKED` on batch overdue updates).
- Active-landlord/tenant scoping, cross-tenant bill_id prevention on manual alerts, and tenant read-only enforcement on mark-as-read.
