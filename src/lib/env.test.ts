import { describe, expect, it } from 'vitest';
import { validateSupabaseEnv } from './env';

function makeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const body = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${header}.${body}.signature`;
}

describe('validateSupabaseEnv', () => {
  const anonJwt = makeJwt({ role: 'anon', iss: 'supabase' });
  const serviceRoleJwt = makeJwt({ role: 'service_role', iss: 'supabase' });

  it('returns MISSING_ENV when URL or anon key is absent or blank', () => {
    expect(validateSupabaseEnv({})).toMatchObject({
      ok: false,
      code: 'MISSING_ENV',
    });
    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: '   ',
        VITE_SUPABASE_ANON_KEY: anonJwt,
      }),
    ).toMatchObject({
      ok: false,
      code: 'MISSING_ENV',
    });
  });

  it('rejects invalid URLs and non-HTTPS remote URLs', () => {
    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'javascript:alert(1)',
        VITE_SUPABASE_ANON_KEY: anonJwt,
      }),
    ).toMatchObject({
      ok: false,
      code: 'INVALID_URL',
    });

    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'http://insecure.supabase.co',
        VITE_SUPABASE_ANON_KEY: anonJwt,
      }),
    ).toMatchObject({
      ok: false,
      code: 'INVALID_URL',
    });
  });

  it('rejects a service_role JWT or sb_secret_ key to prevent client data leaks', () => {
    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: serviceRoleJwt,
      }),
    ).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_SERVICE_ROLE_KEY',
    });

    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'sb_secret_live_1234567890',
      }),
    ).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_SERVICE_ROLE_KEY',
    });
  });

  it('accepts valid HTTPS Supabase URL with anon JWT and strips trailing slash', () => {
    const result = validateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://demo.supabase.co/',
      VITE_SUPABASE_ANON_KEY: anonJwt,
    });

    expect(result).toEqual({
      ok: true,
      config: {
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: anonJwt,
      },
    });
  });

  it('accepts sb_publishable_ keys and local http://127.0.0.1 / localhost URLs', () => {
    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'sb_publishable_local_dev_key',
      }),
    ).toEqual({
      ok: true,
      config: {
        supabaseUrl: 'http://127.0.0.1:54321',
        supabaseAnonKey: 'sb_publishable_local_dev_key',
      },
    });

    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: 'http://localhost:54321',
        VITE_SUPABASE_ANON_KEY: anonJwt,
      }),
    ).toMatchObject({ ok: true });
  });
});
