export type EnvErrorCode =
  | 'MISSING_ENV'
  | 'INVALID_URL'
  | 'FORBIDDEN_SERVICE_ROLE_KEY';

export interface SupabaseEnvConfig {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
}

export type EnvValidationResult =
  | { readonly ok: true; readonly config: SupabaseEnvConfig }
  | { readonly ok: false; readonly code: EnvErrorCode; readonly message: string };

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1']);

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = atob(padded);
    const parsed: unknown = JSON.parse(decoded);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isForbiddenSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const payload = decodeJwtPayload(key);
  return payload?.role === 'service_role';
}

export function validateSupabaseEnv(
  raw: Record<string, string | undefined>,
): EnvValidationResult {
  const rawUrl = raw.VITE_SUPABASE_URL?.trim() ?? '';
  const rawKey = raw.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

  if (!rawUrl || !rawKey) {
    return {
      ok: false,
      code: 'MISSING_ENV',
      message:
        'Supabase environment variables are not configured. Copy .env.example to .env.local and add your project URL and publishable key.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Supabase URL is invalid. Provide a valid HTTPS project URL.',
    };
  }

  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' && LOCAL_HTTP_HOSTS.has(parsed.hostname);

  if ((!isHttps && !isLocalHttp) || parsed.username || parsed.password) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message:
        'Supabase URL must use HTTPS (or http://localhost / http://127.0.0.1 for local development) without embedded credentials.',
    };
  }

  if (isForbiddenSecretKey(rawKey)) {
    return {
      ok: false,
      code: 'FORBIDDEN_SERVICE_ROLE_KEY',
      message:
        'Blocked forbidden service role or secret key in browser configuration. Use only the public anon or publishable key.',
    };
  }

  return {
    ok: true,
    config: {
      supabaseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      supabaseAnonKey: rawKey,
    },
  };
}

export function getSupabaseEnv(): EnvValidationResult {
  return validateSupabaseEnv({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  });
}
