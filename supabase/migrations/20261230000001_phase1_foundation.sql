-- BoardMate Phase 01: Foundation migration
-- Sets up required PostgreSQL extensions and a safe, read-only health check RPC.
-- Security invariants:
--   - Zero PII or internal database metadata exposed
--   - Explicit empty search_path prevents search_path hijacking
--   - Function execution explicitly revoked from PUBLIC and granted only to anon/authenticated

create extension if not exists pgcrypto with schema extensions;

create or replace function public.health_check()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'status', 'ok',
    'service', 'boardmate-db'
  );
$$;

revoke all on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated;

comment on function public.health_check() is
  'Read-only connectivity probe for BoardMate Phase 1 foundation. Exposes no PII or internal DB metadata.';
