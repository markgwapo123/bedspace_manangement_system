# Phase 01 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a clean, secure, responsive React + Vite + TypeScript + Tailwind CSS + Supabase foundation with strict env/key-leak guards, safe error handling, a Supabase Phase 1 health RPC migration, and full TDD verification.

**Architecture:** Single-page React 19 + TypeScript application built with Vite and Tailwind CSS v4, connecting directly to Supabase via `@supabase/supabase-js`. Client configuration is strictly validated at startup to reject missing values, malformed URLs, or accidentally exposed `service_role` keys.

**Tech Stack:** React 19, TypeScript 5, Vite 6, Tailwind CSS v4, React Router v7, `@supabase/supabase-js`, `lucide-react`, Vitest, Testing Library (`@testing-library/react`, `@testing-library/jest-dom`, `jsdom`).

**Spec:** `docs/superpowers/specs/2026-12-30-boardmate-supabase-architecture.md`

## Global Constraints

- Zero data leaks: never commit `.env` or real secrets; client must reject `service_role` JWTs in `VITE_SUPABASE_ANON_KEY`.
- Never expose raw Supabase/PostgreSQL errors or stack traces to end users.
- Responsive across mobile (360px+), tablet, and desktop using the Boarderhub-inspired palette (white/off-white, slate, charcoal, teal).
- All non-trivial logic covered by TDD (RED -> GREEN) with Vitest.
- Every verification step (`npm test`, `npm run typecheck`, `npm run build`) must exit 0.

## Review Focus

1. Accidentally pasting a Supabase `service_role` JWT into `VITE_SUPABASE_ANON_KEY` -> must be rejected with a clear security error before creating the client.
2. Missing or non-HTTPS/invalid `VITE_SUPABASE_URL` -> must return structured unconfigured/invalid status without crashing the landing UI with an unhandled exception.
3. Supabase RPC/network error containing internal SQL details or stack traces -> must be sanitized to a safe user-facing message.
4. Mobile viewport navigation drawer -> must be keyboard-accessible (`aria-expanded`, `aria-label`, Escape closes) and never overflow horizontally.
5. `public.health_check()` PostgreSQL function -> must use `SET search_path = ''`, expose zero PII/internal metadata, and only be callable by `anon` and `authenticated`.

---

### Task 1: Project Scaffold & Tooling Configuration

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`, `index.html`, `vercel.json`, `.env.example`
- Create: `src/index.css`, `src/test/setup.ts`, `src/main.tsx`

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `preview`, `typecheck`, `test`

- [ ] **Step 1:** Create project config files (`package.json`, `tsconfig*.json`, `vite.config.ts`, `index.html`, `vercel.json`, `.env.example`, `src/index.css`, `src/test/setup.ts`).
- [ ] **Step 2:** Install dependencies with `npm install`.
- [ ] **Step 3:** Verify `npx vitest --version` and `npm run typecheck` run cleanly.
- [ ] **Step 4:** Commit scaffold (`chore: scaffold React + Vite + Tailwind + Vitest foundation`).

### Task 2: Environment Validation & Key-Leak Guard (`src/lib/env.ts`)

**Files:**
- Create: `src/lib/env.ts`
- Test: `src/lib/env.test.ts`

**Interfaces:**
- Produces:
  - `export type EnvValidationResult = { ok: true; config: { supabaseUrl: string; supabaseAnonKey: string } } | { ok: false; code: 'MISSING_ENV' | 'INVALID_URL' | 'FORBIDDEN_SERVICE_ROLE_KEY'; message: string }`
  - `export function validateSupabaseEnv(raw: Record<string, string | undefined>): EnvValidationResult`
  - `export function getSupabaseEnv(): EnvValidationResult`

- [ ] **Step 1:** Write failing unit tests in `src/lib/env.test.ts` covering: missing URL/key, invalid URL protocol (rejects `javascript:`, non-http(s)), rejects `service_role` JWT in `VITE_SUPABASE_ANON_KEY`, accepts valid HTTPS URL + `anon` JWT, accepts valid `sb_publishable_` key, accepts `http://127.0.0.1:54321` local Supabase URL.
- [ ] **Step 2:** Run `npx vitest run src/lib/env.test.ts` -> Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/lib/env.ts` cleanly.
- [ ] **Step 4:** Run `npx vitest run src/lib/env.test.ts` -> Expected: PASS.
- [ ] **Step 5:** Commit (`feat: add fail-fast Supabase env validation with service_role leak guard`).

### Task 3: Error Sanitizer, Typed Supabase Client & Health Check (`src/lib/errors.ts`, `src/lib/supabase.ts`, `src/lib/health.ts`)

**Files:**
- Create: `src/lib/errors.ts`, `src/lib/supabase.ts`, `src/lib/health.ts`
- Test: `src/lib/errors.test.ts`, `src/lib/health.test.ts`

**Interfaces:**
- Consumes: `getSupabaseEnv`, `EnvValidationResult` from `src/lib/env.ts`
- Produces:
  - `export function toSafeErrorMessage(error: unknown): string`
  - `export function getSupabaseClient(): SupabaseClient | null`
  - `export type HealthStatus = { state: 'healthy' | 'unconfigured' | 'misconfigured' | 'unreachable'; message: string; checkedAt: string; latencyMs?: number; database?: string }`
  - `export async function checkSystemHealth(deps?: { env?: EnvValidationResult; invokeHealthRpc?: () => Promise<{ data: unknown; error: unknown }> }): Promise<HealthStatus>`

- [ ] **Step 1:** Write failing tests in `src/lib/errors.test.ts` (never leaks SQL error codes/stack traces/JWTs, handles Error/object/string/unknown) and `src/lib/health.test.ts` (unconfigured env, forbidden key misconfigured, healthy RPC response, unreachable RPC failure sanitized).
- [ ] **Step 2:** Run `npx vitest run src/lib/errors.test.ts src/lib/health.test.ts` -> Expected: FAIL.
- [ ] **Step 3:** Implement `src/lib/errors.ts`, `src/lib/supabase.ts`, `src/lib/health.ts`.
- [ ] **Step 4:** Run `npx vitest run src/lib/errors.test.ts src/lib/health.test.ts` -> Expected: PASS.
- [ ] **Step 5:** Commit (`feat: add error sanitizer, Supabase client, and health check service`).

### Task 4: Supabase Phase 1 Foundation Migration & Config

**Files:**
- Create: `supabase/config.toml`
- Create: `supabase/migrations/20261230000001_phase1_foundation.sql`

**Interfaces:**
- Produces: PostgreSQL RPC `public.health_check()` returning `jsonb` (`{ "status": "ok", "service": "boardmate-db" }`), `pgcrypto` extension, locked-down `search_path = ''`, explicit grants to `anon` & `authenticated` only.

- [ ] **Step 1:** Write `supabase/config.toml` and `supabase/migrations/20261230000001_phase1_foundation.sql`.
- [ ] **Step 2:** Verify migration SQL syntax and security properties (no hardcoded secrets, `SET search_path = ''`, `REVOKE ALL ON FUNCTION ... FROM PUBLIC`).
- [ ] **Step 3:** Commit (`feat: add Supabase Phase 1 foundation config and health_check RPC migration`).

### Task 5: Responsive BoardMate Shell & Foundation Pages

**Files:**
- Create: `src/components/layout/AppShell.tsx`
- Create: `src/pages/OverviewPage.tsx`
- Create: `src/pages/SystemStatusPage.tsx`
- Create: `src/pages/NotFoundPage.tsx`
- Create: `src/App.tsx`
- Modify: `src/main.tsx`
- Test: `src/components/layout/AppShell.test.tsx`, `src/pages/SystemStatusPage.test.tsx`, `src/App.test.tsx`

**Interfaces:**
- Consumes: `checkSystemHealth`, `HealthStatus` from `src/lib/health.ts`
- Produces: Responsive mobile-first navigation shell (sidebar on desktop, accessible slide-over drawer on mobile with Escape close), routes `/` (Foundation Overview & Phase Roadmap), `/status` (Live Supabase Health Check & Security Posture), `*` (Clean 404).

- [ ] **Step 1:** Write failing component tests (`AppShell.test.tsx` verifying mobile menu toggle + Escape key close + accessible landmarks; `SystemStatusPage.test.tsx` verifying healthy, unconfigured, and sanitized error states; `App.test.tsx` verifying route navigation and 404).
- [ ] **Step 2:** Run `npx vitest run src/components src/pages src/App.test.tsx` -> Expected: FAIL.
- [ ] **Step 3:** Implement `AppShell.tsx`, `OverviewPage.tsx`, `SystemStatusPage.tsx`, `NotFoundPage.tsx`, `App.tsx`, `main.tsx`.
- [ ] **Step 4:** Run full test suite (`npm test`), typecheck (`npm run typecheck`), and production build (`npm run build`) -> Expected: ALL PASS.
- [ ] **Step 5:** Commit (`feat: add responsive BoardMate shell and Phase 1 foundation pages`).
