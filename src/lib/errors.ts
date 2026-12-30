const NETWORK_PATTERNS = [
  'failed to fetch',
  'networkerror',
  'network request failed',
  'load failed',
];

const TIMEOUT_PATTERNS = ['aborted', 'timeout', 'timed out'];

const AUTH_PATTERNS = [
  'jwt',
  'unauthorized',
  'invalid login',
  'pgrst301',
  'pgrst302',
  'pgrst303',
];

function extractRawSignals(error: unknown): { name: string; text: string } {
  if (error instanceof Error) {
    return {
      name: error.name.toLowerCase(),
      text: error.message.toLowerCase(),
    };
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const code = typeof record.code === 'string' ? record.code : '';
    const message = typeof record.message === 'string' ? record.message : '';
    return {
      name: typeof record.name === 'string' ? record.name.toLowerCase() : '',
      text: `${code} ${message}`.toLowerCase(),
    };
  }
  return { name: '', text: '' };
}

/**
 * Maps arbitrary errors to a fixed allowlist of safe user-facing messages.
 * Never echoes raw SQL, stack traces, credentials, or internal Postgres details.
 */
export function toSafeErrorMessage(error: unknown): string {
  const { name, text } = extractRawSignals(error);

  if (name === 'aborterror' || TIMEOUT_PATTERNS.some((p) => text.includes(p))) {
    return 'The request timed out. Please try again.';
  }
  if (NETWORK_PATTERNS.some((p) => text.includes(p))) {
    return 'Unable to reach the server. Please check your connection and try again.';
  }
  if (AUTH_PATTERNS.some((p) => text.includes(p))) {
    return 'Authentication failed. Please sign in and try again.';
  }
  return 'Something went wrong. Please try again later.';
}
