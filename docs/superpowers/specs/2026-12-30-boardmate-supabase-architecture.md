# BoardMate System Architecture v2.0 (React + Vite + PostgreSQL + Supabase)

**Date:** 2026-12-30
**Status:** Approved baseline (supersedes v1.0 Angular + Express + MongoDB PDF blueprint; aligned with `BoardMate_Landlord_and_Tenant_System_Flow.pdf`)

## 1. Intent & Why

BoardMate is a multi-tenant Boarding House Management SaaS serving three roles (**Super Admin**, **Landlord**, **Tenant**). v2.0 migrates the stack from Angular + Express + MongoDB Atlas to **React + Vite + PostgreSQL + Supabase** to gain:

- Database-enforced multi-tenant isolation via PostgreSQL **Row Level Security (RLS)** (eliminating cross-tenant leak classes at the engine level).
- ACID relational integrity for bills, payments, payment allocations, and immutable financial audit logs.
- Built-in Supabase Auth, Edge Functions, and `pg_cron` scheduling without running a separate Express server.
- Fast, clean, mobile-first UI using React + TypeScript + Vite + Tailwind CSS v4.

## 2. Approaches Considered

1. **Direct Supabase Architecture (Chosen):** React + Vite SPA talking to Supabase (PostgreSQL + RLS + SQL RPCs + Edge Functions + `pg_cron`). Smallest codebase, zero extra server hosting, strongest tenant isolation via PostgreSQL RLS, ACID transactions for billing/payments.
2. **React + Vite + Separate Node/Express API + Supabase Postgres:** Duplicates auth, validation, and hosting surface area without solving any problem Supabase RLS + RPCs/Edge Functions do not already solve. Rejected (unnecessary complexity).
3. **Full-stack Meta-framework (Next.js) + Supabase:** Conflicts with the user's explicit React + Vite choice. Rejected.

## 3. Technology Stack (Chosen Defaults)

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite | Requested stack; strict typing catches bugs at build time |
| Routing | React Router v7 | Clean role-based layout nesting and route guards |
| Styling | Tailwind CSS v4 + `lucide-react` | Responsive mobile-first utilities; Boarderhub-inspired palette (white/off-white `#F8FAFC`, slate `#64748B`, charcoal `#0F172A`, teal `#0D9488`) |
| Database & Auth | Supabase (PostgreSQL + Supabase Auth + RLS) | ACID financial integrity + DB-level multi-tenant isolation |
| Privileged / Atomic Logic | PostgreSQL `SECURITY DEFINER` RPCs + Supabase Edge Functions | Keeps `service_role` key strictly off the client |
| Scheduled Jobs | Supabase `pg_cron` + SQL/Edge Functions | Timezone-aware daily rent reminders, overdue checks, subscription expiration with idempotency keys |
| Testing | Vitest + Testing Library (`jsdom`) | Native Vite test runner for fast TDD |
| Deployment | Vercel (SPA + security headers) + Supabase Cloud | Zero-ops scaling, HTTPS by default |

## 4. Security & Zero-Data-Leak Boundaries

1. **Client key isolation:** Browser code only ever uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable key). `env.ts` decodes JWT payloads (when JWT-formatted) and refuses to boot if a `service_role` key is accidentally supplied.
2. **Mandatory RLS:** Starting in Phase 2, every application table enables `ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`. Every landlord-owned row carries `landlord_id` and is guarded by `auth.uid()`-derived policies—never trusting client-supplied `landlord_id`.
3. **No raw error leakage:** UI surfaces sanitized, user-friendly error messages via `src/lib/errors.ts`; raw Postgres codes, stack traces, and credentials are never rendered.
4. **Financial immutability:** Bills, payments, and allocations are never hard-deleted; corrections use reversal records + `audit_logs`.
5. **Tenant password privacy:** Landlord invites tenants via one-time expiring hashed tokens; tenants set their own password directly via Supabase Auth.
6. **HTTP hardening:** `vercel.json` sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`.

## 5. Phased Delivery Plan

| Phase | Scope | Exit Gate |
|---|---|---|
| **01 — Foundation** | Repo setup, React+Vite+TS+Tailwind+Vitest scaffold, env/key-leak guard, Supabase client & safe health check RPC migration, responsive BoardMate shell, security headers | `npm test`, `npm run typecheck`, `npm run build` all green |
| **02 — Database Schema & RLS** | All 15 PostgreSQL tables, constraints, indexes, helper functions, and strict RLS policies for Super Admin / Landlord / Tenant | SQL migration applies cleanly; RLS policy matrix verified |
| **03 — Auth & Role Routing** | Sign-up, sign-in, session persistence, logout, role-based route guards & layouts, account status checks | Auth flows + guard unit/integration tests pass |
| **04 — Super Admin Portal** | Platform dashboard, landlord monitoring, manual subscription activation/reactivation, announcements, audit logs | Super Admin tests + audit trail verified |
| **05 — Landlord Onboarding & Subscriptions** | Landlord profile, one-calendar-month trial (calendar-month arithmetic), DB-enforced subscription access gate | Trial arithmetic & expired-block tests pass |
| **06 — Properties & Rooms** | Boarding houses & rooms CRUD, derived occupancy and bill-status counts (SQL views/queries) | Occupancy derivation tests pass |
| **07 — Tenant Management & Invitations** | Tenant records, room assignment, expiring hashed invitation tokens, tenant self-activation | Invitation expiry/one-time tests pass |
| **08 — Billing & Payment Allocations** | Monthly bills, atomic multi-bill payment allocation RPC, non-negative balance & timezone-aware overdue days | Financial invariant & reversal tests pass |
| **09 — Tenant Portal** | Tenant dashboard, assigned room, bills, payment history, profile, expired-landlord read-only mode | Tenant isolation & read-only tests pass |
| **10 — Rent Alert & Reminder Engine** | Daily `pg_cron` job: 5-day reminder, due-date alert, daily overdue alert (idempotent), one-way manual landlord alerts, inbox | Idempotency & timezone tests pass |
| **11 — Expenses & Reports** | Expenses CRUD, income, collections, balances, occupancy, and net income reports | Report accuracy tests pass |
| **12 — Hardening & Deployment** | Cross-tenant security verification, responsive QA across mobile/tablet/desktop, Vercel + Supabase production rollout & backups | Full security & E2E verification green |
