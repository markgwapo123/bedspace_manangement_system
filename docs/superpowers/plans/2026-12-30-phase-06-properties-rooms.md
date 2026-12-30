# Phase 06 — Properties & Rooms Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver complete, secure, responsive Boarding House Properties and Rooms management for landlords with derived occupancy statuses (`AVAILABLE`, `OCCUPIED`, `FULL`, `UNDER_MAINTENANCE`), active-tenant bill-status counts per room, and database-enforced capacity/maintenance/ownership invariants.

**Architecture:**
- `supabase/migrations/20261230000009_phase6_properties_rooms.sql`: drops direct landlord INSERT/UPDATE RLS policies on `properties` & `rooms` and replaces them with 4 `SECURITY DEFINER` RPCs (`landlord_list_properties`, `landlord_save_property`, `landlord_list_rooms`, `landlord_save_room`) gated by `current_landlord_id()` + `current_landlord_has_active_subscription()`, `SET search_path = ''`, zero `current_user` checks, advisory/row locks, and immutable `audit_logs`.
- `src/types/property.ts` & `src/lib/properties.ts`: strict validators, derived status helper, parsers, and sanitized RPC calls.
- `src/pages/landlord/{LandlordPropertiesPage,LandlordRoomsPage}.tsx`: mobile-first responsive cards, search/filters, room detail view, and accessible add/edit modals wired into `src/App.tsx`.

**Tech Stack:** PostgreSQL 15+ (Supabase), React 19, TypeScript 5, React Router v7, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- Never accept a client-supplied `landlord_id`; always derive from `public.current_landlord_id()` and require `public.current_landlord_has_active_subscription()`.
- Never store manual occupancy counters; derive active tenant counts (`status = 'ACTIVE'`), 4-state room status, and live timezone-aware bill counts dynamically in SQL.
- Block reducing room `capacity` below current active tenant count, block setting `is_under_maintenance = true` or `is_active = false` on rooms with active tenants, and block deactivating properties with active tenants.
- Reject `NaN`/`Infinity`/negative/overflow/>2-decimal `monthly_rate`, invalid IANA timezones, and invalid contact emails at both client and SQL boundaries.
- Mobile-first responsive layouts with accessible modals and sanitized error messages.

## Review Focus

1. Direct PostgREST `INSERT`/`UPDATE` bypass on `properties` or `rooms` -> policies dropped in `000009` so all writes go through audited, validated RPCs.
2. Cross-landlord `property_id` or `room_id` tampering in `landlord_save_room` / `landlord_save_property` -> explicitly verifies ownership against `v_landlord_id` (`P0002` / `42501`).
3. Concurrent room edit while tenant assigned -> lock room row `FOR UPDATE` before checking `active_tenant_count` against `capacity` / `is_under_maintenance` / `is_active`.
4. Duplicate `room_number` in the same property -> friendly sanitized message instead of generic error or raw constraint leak.
5. Property/room timezone -> bill overdue counts in `landlord_list_rooms()` use `(now() at time zone property_tz)::date`, not UTC.

---

### Task 1: TDD Tests for Phase 06 SQL, Validators, and Pages

**Files:**
- Create: `src/test/phase6-properties-rooms-migration.test.ts`
- Create: `src/lib/properties.test.ts`
- Create: `src/pages/landlord/LandlordPropertiesPage.test.tsx`
- Create: `src/pages/landlord/LandlordRoomsPage.test.tsx`

### Task 2: Phase 06 PostgreSQL Migration (`000009`) & DB Types

**Files:**
- Create: `supabase/migrations/20261230000009_phase6_properties_rooms.sql`
- Modify: `src/types/database.ts`

### Task 3: Property & Room Types, Validators, Error Mapping & Service

**Files:**
- Create: `src/types/property.ts`
- Create: `src/lib/properties.ts`
- Modify: `src/lib/errors.ts`, `src/lib/errors.test.ts`

### Task 4: Responsive Properties & Rooms Pages and Routing

**Files:**
- Create: `src/pages/landlord/LandlordPropertiesPage.tsx`
- Create: `src/pages/landlord/LandlordRoomsPage.tsx`
- Modify: `src/App.tsx`
