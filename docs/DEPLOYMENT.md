# BoardMate Production Deployment Guide

Concise checklist for deploying BoardMate safely to **Supabase Cloud (PostgreSQL + Auth + Storage)** and **Vercel (React + Vite SPA)**.

---

## 1. Supabase Cloud Setup

### 1.1 Run Database Migrations (Strict Order)
Open **Supabase Dashboard → SQL Editor** and execute all 15 migrations in `supabase/migrations/` sequentially (`000001` through `000015`):

1. `20261230000001_phase1_foundation.sql`
2. `20261230000002_phase2_schema.sql`
3. `20261230000003_phase2_rls.sql`
4. `20261230000004_phase2_flow_alignment.sql`
5. `20261230000005_phase3_auth_onboarding.sql`
6. `20261230000006_phase4_super_admin_rpcs.sql`
7. `20261230000007_phase4_table_grants_and_landlord_filter.sql`
8. `20261230000008_phase5_landlord_dashboard_and_subscription.sql`
9. `20261230000009_phase6_properties_rooms.sql`
10. `20261230000010_phase7_tenants_invitations.sql`
11. `20261230000011_phase8_billing_payments.sql`
12. `20261230000012_phase9_tenant_portal.sql`
13. `20261230000013_phase10_rent_alerts.sql`
14. `20261230000014_phase11_expenses_reports.sql`
15. `20261230000015_phase12_security_hardening.sql`

### 1.2 Auth & Email Configuration
In **Supabase Dashboard → Authentication**:
- **URL Configuration:**
  - **Site URL:** `https://<your-production-domain>`
  - **Redirect URLs:** add `https://<your-production-domain>/**` (and `http://localhost:5173/**` for local dev only).
- **Providers → Email:**
  - Enable **Confirm email** (required by `accept_tenant_invitation()` and landlord registration).
  - Set minimum password length to **8+** characters with complexity enabled.
- **SMTP (Recommended for Production):** Configure a custom SMTP provider (Resend, Postmark, or SES) so verification emails are not throttled by Supabase's default rate limit.

### 1.3 Storage (`expense-receipts` Bucket)
In **Supabase Dashboard → Storage**, verify the **private** bucket `expense-receipts` exists:
- **Public:** `false` (private only; receipts open via 120-second signed URLs).
- **File size limit:** `5242880` bytes (5 MB).
- **Allowed MIME types:** `image/jpeg`, `image/png`, `image/webp`, `application/pdf`.
- If migration `000014` could not create `storage.objects` policies under your SQL Editor role, add landlord-scoped folder policies (`(storage.foldername(name))[1] = public.current_landlord_id()::text`) in the Storage Policies UI.

### 1.4 Scheduled Jobs (`pg_cron`)
In **Supabase Dashboard → Database → Extensions**, enable **`pg_cron`**, then confirm both hourly jobs exist:
```sql
select jobname, schedule, command, active
from cron.job
where jobname in (
  'boardmate-daily-rent-reminders',
  'boardmate-expire-subscriptions-hourly'
);
```
If either job is missing (e.g., `pg_cron` was enabled after running migrations), re-run the `do $$ ... cron.schedule(...) $$` blocks at the bottom of migrations `000013` and `000015`.

### 1.5 Promote Initial Super Admin
Create a dedicated Super Admin user in **Authentication → Users** (do NOT reuse a landlord or tenant account), confirm its email, then run in SQL Editor:
```sql
insert into public.users (id, email, full_name, role, account_status, email_verified_at)
select id, lower(email), 'Platform Administrator', 'SUPER_ADMIN', 'ACTIVE', coalesce(email_confirmed_at, now())
from auth.users
where lower(email) = lower('admin@your-domain.com')
on conflict (id) do update
  set role = 'SUPER_ADMIN',
      account_status = 'ACTIVE',
      email_verified_at = coalesce(public.users.email_verified_at, now());
```

### 1.6 Backups
Enable **Daily Automated Backups** (and Point-in-Time Recovery on Pro plans) under **Database → Backups**.

---

## 2. Vercel Frontend Deployment

1. Import the repository in **Vercel** (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
2. Add **only** these two public environment variables (Production + Preview):
   - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = `<your-anon-publishable-key>`
   > **NEVER** set `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_*` key in Vercel frontend variables. `src/lib/env.ts` blocks secret keys at startup.
3. Verify `vercel.json` is deployed with all security headers (`Content-Security-Policy`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Strict-Transport-Security`, `X-Permitted-Cross-Domain-Policies: none`).

---

## 3. Post-Deploy Smoke Test Checklist

- [ ] `/status` reports healthy Supabase connectivity and zero env errors.
- [ ] **Super Admin** (`/admin`): view dashboard KPIs, activate/disable a test landlord subscription, publish/unpublish/delete an announcement, verify entries appear in `/admin/audit-logs`.
- [ ] **Landlord** (`/landlord`): register a new account (verifies 1-calendar-month free trial), create a property and room, invite a tenant, generate a monthly rent bill, record an Auto-FIFO payment, run due reminders, record an expense with a receipt, and export an operational report CSV.
- [ ] **Tenant** (`/activate?token=...` → `/tenant`): activate with the one-time link (confirm `?token=` is stripped from the browser URL), view boarding house, rent bills, payment history, and notifications; confirm read-only fallback when landlord subscription is disabled.
- [ ] **Security Headers:** Inspect response headers on `https://<your-production-domain>/login` in DevTools Network tab to confirm CSP and `Referrer-Policy: no-referrer`.
