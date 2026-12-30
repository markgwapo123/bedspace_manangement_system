# Phase 07 — Tenant Management & Secure Invitations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver complete, secure Landlord Tenant Management (create, edit, reassign room, move out) and one-time expiring SHA-256 hashed tenant invitations where tenants activate their own accounts and set their own passwords on `/activate`.

**Architecture:**
- `supabase/migrations/20261230000010_phase7_tenants_invitations.sql`:
  - Drops direct landlord `INSERT`/`UPDATE` RLS policies and revokes `INSERT, UPDATE` table grants on `tenants` and `invitations`.
  - Adds 8 hardened `SECURITY DEFINER` RPCs (`SET search_path = ''`, zero `current_user` checks): `landlord_list_tenants`, `landlord_create_tenant_with_invite`, `landlord_update_tenant`, `landlord_move_out_tenant`, `landlord_reissue_invitation`, `landlord_revoke_invitation`, `preview_tenant_invitation` (`anon, authenticated`), and `accept_tenant_invitation` (`authenticated`).
  - Tokens generated via `extensions.gen_random_bytes(32)` (256-bit) and stored solely as SHA-256 hex hashes (`extensions.digest(..., 'sha256')`).
- `src/types/tenant.ts`, `src/lib/tenants.ts`, `src/pages/landlord/LandlordTenantsPage.tsx`, `src/pages/auth/ActivateTenantPage.tsx`, wired in `src/App.tsx`.

**Tech Stack:** PostgreSQL 15+ (`pgcrypto`), Supabase Auth, React 19, TypeScript 5, React Router v7, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- Landlord NEVER sees, sets, or stores a tenant's password.
- Raw invitation tokens are NEVER persisted in PostgreSQL — only SHA-256 hashes are stored; raw token is returned once at creation/reissue and expires in 72 hours.
- `accept_tenant_invitation` enforces strict email match (`lower(auth.users.email) = lower(invitations.email)`), rejects non-`TENANT` existing users, enforces room capacity under `FOR UPDATE` locks, marks invitation `ACCEPTED`, links `tenants.user_id`, sets `tenants.status = 'ACTIVE'`, and writes audit logs.
- `landlord_create_tenant_with_invite` and `landlord_update_tenant` lock the target property (`FOR SHARE`) and room (`FOR UPDATE`), blocking over-capacity assignments and maintenance/inactive rooms.
- `landlord_move_out_tenant` preserves all tenant bills/payments/history, revokes pending invitations, and frees room occupancy immediately.

## Review Focus

1. Email hijacking on `/activate?token=...` -> `accept_tenant_invitation` MUST verify `lower(auth.users.email) = lower(inv.email)` so another authenticated user cannot redeem someone else's token.
2. Role corruption -> `accept_tenant_invitation` MUST reject if `auth.uid()` already exists in `public.users` with `role <> 'TENANT'` or `account_status <> 'ACTIVE'`.
3. Concurrent bed over-allocation -> both `landlord_create_tenant_with_invite` and `landlord_update_tenant` lock the target room `FOR UPDATE` and check `(ACTIVE + PENDING_INVITE)` count < `capacity`.
4. Token leakage -> `landlord_list_tenants()` MUST NOT return `token_hash`; `preview_tenant_invitation()` MUST return generic `{ valid: false }` for invalid/expired/revoked/accepted tokens.
5. `MOVED_OUT` tenant reactivation/immutability -> `landlord_update_tenant` rejects editing `MOVED_OUT` tenants; `move_out_date` enforces `>= move_in_date`.

---

### Task 1: TDD Tests for Phase 07 SQL, Validators, and Pages

**Files:**
- Create: `src/test/phase7-tenants-invitations-migration.test.ts`
- Create: `src/lib/tenants.test.ts`
- Create: `src/pages/landlord/LandlordTenantsPage.test.tsx`
- Create: `src/pages/auth/ActivateTenantPage.test.tsx`

### Task 2: Phase 07 PostgreSQL RPC Migration (`000010`) & DB Types

**Files:**
- Create: `supabase/migrations/20261230000010_phase7_tenants_invitations.sql`
- Modify: `src/types/database.ts`

### Task 3: Tenant Types, Validators, Safe Error Mapping & Service

**Files:**
- Create: `src/types/tenant.ts`
- Create: `src/lib/tenants.ts`
- Modify: `src/lib/errors.ts`

### Task 4: Responsive Landlord Tenants & Public Tenant Activation Pages

**Files:**
- Create: `src/pages/landlord/LandlordTenantsPage.tsx`
- Create: `src/pages/auth/ActivateTenantPage.tsx`
- Modify: `src/App.tsx`
