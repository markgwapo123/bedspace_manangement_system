import { describe, expect, it, vi } from 'vitest';
import { checkSystemHealth } from './health';

describe('checkSystemHealth', () => {
  it('returns unconfigured when Supabase env vars are missing without invoking RPC', async () => {
    const invokeHealthRpc = vi.fn();
    const status = await checkSystemHealth({
      env: {
        ok: false,
        code: 'MISSING_ENV',
        message: 'Supabase environment variables are not configured.',
      },
      invokeHealthRpc,
    });

    expect(status.state).toBe('unconfigured');
    expect(invokeHealthRpc).not.toHaveBeenCalled();
  });

  it('returns misconfigured when a forbidden service_role key is detected', async () => {
    const invokeHealthRpc = vi.fn();
    const status = await checkSystemHealth({
      env: {
        ok: false,
        code: 'FORBIDDEN_SERVICE_ROLE_KEY',
        message: 'Blocked forbidden service role key.',
      },
      invokeHealthRpc,
    });

    expect(status.state).toBe('misconfigured');
    expect(status.message).toContain('service role');
    expect(invokeHealthRpc).not.toHaveBeenCalled();
  });

  it('returns healthy with database service name and latency when RPC succeeds', async () => {
    const status = await checkSystemHealth({
      env: {
        ok: true,
        config: {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'sb_publishable_demo',
        },
      },
      invokeHealthRpc: async () => ({
        data: { status: 'ok', service: 'boardmate-db' },
        error: null,
      }),
    });

    expect(status.state).toBe('healthy');
    expect(status.database).toBe('boardmate-db');
    expect(typeof status.latencyMs).toBe('number');
    expect(status.checkedAt).toBeTruthy();
  });

  it('returns unreachable with a sanitized message when RPC fails', async () => {
    const status = await checkSystemHealth({
      env: {
        ok: true,
        config: {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'sb_publishable_demo',
        },
      },
      invokeHealthRpc: async () => ({
        data: null,
        error: { message: 'relation "internal_secrets" does not exist' },
      }),
    });

    expect(status.state).toBe('unreachable');
    expect(status.message).not.toContain('internal_secrets');
    expect(status.message).not.toContain('relation');
  });

  it('returns unreachable with connectivity message when RPC throws network error', async () => {
    const status = await checkSystemHealth({
      env: {
        ok: true,
        config: {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'sb_publishable_demo',
        },
      },
      invokeHealthRpc: async () => {
        throw new TypeError('Failed to fetch');
      },
    });

    expect(status.state).toBe('unreachable');
    expect(status.message).toBe(
      'Unable to reach the server. Please check your connection and try again.',
    );
  });

  it('aborts and returns timeout message when health RPC exceeds timeoutMs', async () => {
    const status = await checkSystemHealth({
      env: {
        ok: true,
        config: {
          supabaseUrl: 'https://demo.supabase.co',
          supabaseAnonKey: 'sb_publishable_demo',
        },
      },
      timeoutMs: 25,
      invokeHealthRpc: (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    });

    expect(status.state).toBe('unreachable');
    expect(status.message).toBe('The request timed out. Please try again.');
  });
});
