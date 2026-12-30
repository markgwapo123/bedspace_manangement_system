import { describe, expect, it, vi } from 'vitest';
import { createTypedSupabaseClient } from './supabase';

describe('createTypedSupabaseClient', () => {
  it('returns null and never constructs a client when env is invalid or forbidden', () => {
    const factory = vi.fn();

    expect(
      createTypedSupabaseClient(
        {
          ok: false,
          code: 'FORBIDDEN_SERVICE_ROLE_KEY',
          message: 'Blocked',
        },
        factory,
      ),
    ).toBeNull();

    expect(
      createTypedSupabaseClient(
        {
          ok: false,
          code: 'MISSING_ENV',
          message: 'Missing',
        },
        factory,
      ),
    ).toBeNull();

    expect(factory).not.toHaveBeenCalled();
  });

  it('constructs a typed client with secure auth options when env is valid', () => {
    const fakeClient = { rpc: vi.fn() };
    const factory = vi.fn().mockReturnValue(fakeClient);

    const client = createTypedSupabaseClient(
      {
        ok: true,
        config: {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'sb_publishable_demo',
        },
      },
      factory,
    );

    expect(client).toBe(fakeClient);
    expect(factory).toHaveBeenCalledWith(
      'https://demo.supabase.co',
      'sb_publishable_demo',
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      },
    );
  });
});
