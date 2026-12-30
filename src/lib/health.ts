import { getSupabaseEnv, type EnvValidationResult } from './env';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

export type HealthState =
  | 'healthy'
  | 'unconfigured'
  | 'misconfigured'
  | 'unreachable';

export interface HealthStatus {
  readonly state: HealthState;
  readonly message: string;
  readonly checkedAt: string;
  readonly latencyMs?: number;
  readonly database?: string;
}

export interface HealthCheckDeps {
  readonly env?: EnvValidationResult;
  readonly timeoutMs?: number;
  readonly invokeHealthRpc?: (
    signal: AbortSignal,
  ) => Promise<{ data: unknown; error: unknown }>;
}

const DEFAULT_HEALTH_TIMEOUT_MS = 8_000;

function isValidHealthPayload(
  data: unknown,
): data is { status: 'ok'; service: string } {
  if (!data || typeof data !== 'object') return false;
  const record = data as Record<string, unknown>;
  return record.status === 'ok' && typeof record.service === 'string';
}

export async function checkSystemHealth(
  deps?: HealthCheckDeps,
): Promise<HealthStatus> {
  const checkedAt = new Date().toISOString();
  const env = deps?.env ?? getSupabaseEnv();

  if (!env.ok) {
    return {
      state: env.code === 'MISSING_ENV' ? 'unconfigured' : 'misconfigured',
      message: env.message,
      checkedAt,
    };
  }

  const invoke =
    deps?.invokeHealthRpc ??
    (async (signal: AbortSignal) => {
      const client = getSupabaseClient();
      if (!client) {
        return { data: null, error: new Error('Supabase client unavailable') };
      }
      const response = await client.rpc('health_check').abortSignal(signal);
      return { data: response.data, error: response.error };
    });

  const controller = new AbortController();
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const { data, error } = await invoke(controller.signal);
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));

    if (error) {
      return {
        state: 'unreachable',
        message: toSafeErrorMessage(error),
        checkedAt,
      };
    }

    if (!isValidHealthPayload(data)) {
      return {
        state: 'unreachable',
        message:
          'Database health check returned an unexpected response. Ensure Phase 1 migration has been applied.',
        checkedAt,
      };
    }

    return {
      state: 'healthy',
      message: 'Connected to Supabase PostgreSQL health endpoint.',
      checkedAt,
      latencyMs,
      database: data.service,
    };
  } catch (error) {
    return {
      state: 'unreachable',
      message: toSafeErrorMessage(error),
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
