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
  'invalid credentials',
  'pgrst301',
  'pgrst302',
  'pgrst303',
];

const EMAIL_UNCONFIRMED_PATTERNS = ['email not confirmed'];
const USER_EXISTS_PATTERNS = ['user already registered', 'already been registered'];
const RATE_LIMIT_PATTERNS = ['rate limit', 'too many requests', 'over_email_send_rate_limit'];
const SAME_PASSWORD_PATTERNS = ['same_password', 'different from the old password', 'should be different'];
const WEAK_PASSWORD_PATTERNS = ['weak_password', 'password is too weak'];
const REAUTH_PATTERNS = ['reauthentication_needed', 'reauthentication required'];
const DUPLICATE_ROOM_PATTERNS = [
  'rooms_property_room_number_uniq',
  'rooms_property_room_number_lower_uidx',
];
const ACTIVE_TENANTS_BLOCK_PATTERNS = [
  'cannot deactivate a property that has active tenants',
  'while it has active tenants',
  'lower than current active tenant count',
];
const INACTIVE_PROPERTY_BLOCK_PATTERNS = [
  'cannot add a room to an inactive property',
  'cannot activate a room in an inactive property',
];
const INVALID_TIMEZONE_PATTERNS = ['invalid iana timezone'];
const SUBSCRIPTION_REQUIRED_PATTERNS = ['active landlord subscription required'];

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
  if (EMAIL_UNCONFIRMED_PATTERNS.some((p) => text.includes(p))) {
    return 'Please verify your email address before signing in.';
  }
  if (USER_EXISTS_PATTERNS.some((p) => text.includes(p))) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (RATE_LIMIT_PATTERNS.some((p) => text.includes(p))) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (SAME_PASSWORD_PATTERNS.some((p) => text.includes(p))) {
    return 'New password must be different from your current password.';
  }
  if (WEAK_PASSWORD_PATTERNS.some((p) => text.includes(p))) {
    return 'Password is too weak. Choose a stronger password.';
  }
  if (REAUTH_PATTERNS.some((p) => text.includes(p))) {
    return 'Please sign in again before changing your password.';
  }
  if (DUPLICATE_ROOM_PATTERNS.some((p) => text.includes(p))) {
    return 'A room with that room number already exists in this property.';
  }
  if (ACTIVE_TENANTS_BLOCK_PATTERNS.some((p) => text.includes(p))) {
    return 'Action blocked because active tenants are currently assigned. Reassign or move out active tenants first.';
  }
  if (INACTIVE_PROPERTY_BLOCK_PATTERNS.some((p) => text.includes(p))) {
    return 'Reactivate the parent property before adding or activating rooms in it.';
  }
  if (INVALID_TIMEZONE_PATTERNS.some((p) => text.includes(p))) {
    return 'Selected timezone is not supported. Choose a valid IANA timezone.';
  }
  if (SUBSCRIPTION_REQUIRED_PATTERNS.some((p) => text.includes(p))) {
    return 'An active landlord subscription is required to perform this action.';
  }
  if (AUTH_PATTERNS.some((p) => text.includes(p))) {
    return 'Authentication failed. Please sign in and try again.';
  }
  return 'Something went wrong. Please try again later.';
}
