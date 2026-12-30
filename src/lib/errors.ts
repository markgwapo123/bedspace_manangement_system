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
  'authentication required',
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
const DUPLICATE_TENANT_EMAIL_PATTERNS = ['tenants_landlord_active_email_uidx'];
const ROOM_FULL_PATTERNS = ['room is at full capacity', 'target room is at full capacity', 'assigned room is at full capacity'];
const ROOM_UNAVAILABLE_PATTERNS = [
  'selected room is unavailable or under maintenance',
  'assigned room is currently unavailable',
];
const PROPERTY_UNAVAILABLE_PATTERNS = ['selected property is not available'];
const MOVE_OUT_DATE_PATTERNS = ['move-out date cannot be earlier than move-in date'];
const MOVED_OUT_EDIT_PATTERNS = ['cannot edit a moved-out tenant record'];
const INVITE_REISSUE_PENDING_PATTERNS = ['invitations can only be reissued for pending tenants'];
const INVITE_EMAIL_VERIFY_PATTERNS = ['email address must be verified before accepting this invitation'];
const INVITE_STATE_CHANGED_PATTERNS = ['invitation state changed'];
const LANDLORD_INACTIVE_PATTERNS = ['landlord subscription is currently inactive'];
const ACCOUNT_INACTIVE_PATTERNS = ['account is not active'];
const INVITE_INVALID_PATTERNS = ['invalid or expired invitation token', 'invitation is no longer valid'];
const INVITE_EMAIL_MISMATCH_PATTERNS = ['signed-in email does not match this invitation'];
const NON_TENANT_ROLE_PATTERNS = ['belongs to a non-tenant role', 'already has an active tenancy'];
const DUPLICATE_BILL_PERIOD_PATTERNS = ['rental_bills_tenant_period_active_uidx'];
const VOID_PAID_BILL_PATTERNS = ['cannot void a bill with allocated payments'];
const PAYMENT_OVER_BALANCE_PATTERNS = [
  'payment amount exceeds tenant total open balance',
  'payment amount exceeds open bill balance',
];
const PAYMENT_ALLOC_MISMATCH_PATTERNS = [
  'allocated amounts must equal the total payment amount',
  'duplicate bill ids in payment allocation',
  'one or more selected bills are invalid or voided',
  'manual allocations must be a non-empty array of bills',
];
const PAYMENT_REVERSAL_BLOCK_PATTERNS = [
  'payment has already been reversed',
  'payments_reverses_payment_uidx',
  'reversal entries cannot be reversed',
];
const BILL_ACTIVE_TENANT_ONLY_PATTERNS = ['bills can only be created for active tenants'];
const BILL_NOT_FOUND_PATTERNS = ['bill not found'];
const PAYMENT_NOT_FOUND_PATTERNS = ['payment not found'];
const BILL_PERIOD_ORDER_PATTERNS = ['billing period end date cannot be earlier than start date'];
const TENANT_READ_ONLY_PATTERNS = [
  'profile contact updates are unavailable while in read-only mode',
];
const TENANT_NOTIF_READ_ONLY_PATTERNS = [
  'notification updates are unavailable while in read-only mode',
];
const TENANT_ACCOUNT_REQUIRED_PATTERNS = ['active tenant account required'];
const MANUAL_ALERT_ACTIVE_ONLY_PATTERNS = ['manual alerts can only be sent to active tenants'];
const ALERT_BILL_INVALID_PATTERNS = ['selected bill is invalid or voided'];
const EXPENSE_VOIDED_EDIT_PATTERNS = ['voided expenses cannot be edited'];
const EXPENSE_NOT_FOUND_PATTERNS = ['expense not found'];
const INVALID_RECEIPT_PATH_PATTERNS = ['invalid receipt storage path'];
const REPORT_RANGE_PATTERNS = [
  'end date cannot be earlier than start date',
  'report date range cannot exceed 5 years',
];
const STORAGE_NOT_FOUND_PATTERNS = ['bucket not found', 'object not found'];
const STORAGE_LIMIT_PATTERNS = ['maximum allowed size', 'payload too large', 'entity too large'];
const STORAGE_MIME_PATTERNS = ['mime type', 'invalid_mime_type'];
const ANNOUNCEMENT_NOT_FOUND_PATTERNS = ['announcement not found'];
const ANNOUNCEMENT_EXPIRY_PATTERNS = ['announcement expiry must be in the future'];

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
  if (DUPLICATE_TENANT_EMAIL_PATTERNS.some((p) => text.includes(p))) {
    return 'An active or pending tenant with this email already exists in your portfolio.';
  }
  if (ROOM_FULL_PATTERNS.some((p) => text.includes(p))) {
    return 'The selected room is already at full capacity.';
  }
  if (ROOM_UNAVAILABLE_PATTERNS.some((p) => text.includes(p))) {
    return 'The selected room is unavailable or currently under maintenance.';
  }
  if (PROPERTY_UNAVAILABLE_PATTERNS.some((p) => text.includes(p))) {
    return 'The selected property is currently inactive or unavailable.';
  }
  if (MOVE_OUT_DATE_PATTERNS.some((p) => text.includes(p))) {
    return 'Move-out date cannot be earlier than the move-in date.';
  }
  if (MOVED_OUT_EDIT_PATTERNS.some((p) => text.includes(p))) {
    return 'Moved-out tenant records are read-only and cannot be edited.';
  }
  if (INVITE_REISSUE_PENDING_PATTERNS.some((p) => text.includes(p))) {
    return 'Invitations can only be reissued for tenants who have not activated yet.';
  }
  if (INVITE_EMAIL_VERIFY_PATTERNS.some((p) => text.includes(p))) {
    return 'Please verify your email address before accepting this invitation.';
  }
  if (INVITE_STATE_CHANGED_PATTERNS.some((p) => text.includes(p))) {
    return 'This invitation was just updated. Please try again.';
  }
  if (LANDLORD_INACTIVE_PATTERNS.some((p) => text.includes(p))) {
    return 'This boarding house account is currently inactive. Please contact your landlord.';
  }
  if (ACCOUNT_INACTIVE_PATTERNS.some((p) => text.includes(p))) {
    return 'Your account is currently suspended or disabled.';
  }
  if (INVITE_INVALID_PATTERNS.some((p) => text.includes(p))) {
    return 'This invitation link is invalid, expired, or has already been used.';
  }
  if (INVITE_EMAIL_MISMATCH_PATTERNS.some((p) => text.includes(p))) {
    return 'Please sign in with the exact email address that received this invitation.';
  }
  if (NON_TENANT_ROLE_PATTERNS.some((p) => text.includes(p))) {
    return 'This account cannot accept this tenant invitation.';
  }
  if (DUPLICATE_BILL_PERIOD_PATTERNS.some((p) => text.includes(p))) {
    return 'An active bill already exists for this tenant and billing period.';
  }
  if (VOID_PAID_BILL_PATTERNS.some((p) => text.includes(p))) {
    return 'Cannot void a bill that already has payments. Reverse the payment first.';
  }
  if (PAYMENT_OVER_BALANCE_PATTERNS.some((p) => text.includes(p))) {
    return 'Payment amount exceeds the open bill balance.';
  }
  if (PAYMENT_ALLOC_MISMATCH_PATTERNS.some((p) => text.includes(p))) {
    return 'Check your bill allocations: amounts must be valid, unique, and equal the payment total.';
  }
  if (PAYMENT_REVERSAL_BLOCK_PATTERNS.some((p) => text.includes(p))) {
    return 'This payment has already been reversed or cannot be reversed.';
  }
  if (BILL_ACTIVE_TENANT_ONLY_PATTERNS.some((p) => text.includes(p))) {
    return 'Bills can only be created for active tenants assigned to a room.';
  }
  if (BILL_NOT_FOUND_PATTERNS.some((p) => text.includes(p))) {
    return 'The requested bill could not be found.';
  }
  if (PAYMENT_NOT_FOUND_PATTERNS.some((p) => text.includes(p))) {
    return 'The requested payment could not be found.';
  }
  if (BILL_PERIOD_ORDER_PATTERNS.some((p) => text.includes(p))) {
    return 'Billing period end date cannot be earlier than the start date.';
  }
  if (TENANT_READ_ONLY_PATTERNS.some((p) => text.includes(p))) {
    return 'Contact details cannot be updated while your account is in read-only mode.';
  }
  if (TENANT_NOTIF_READ_ONLY_PATTERNS.some((p) => text.includes(p))) {
    return 'Notifications cannot be updated while your account is in read-only mode.';
  }
  if (TENANT_ACCOUNT_REQUIRED_PATTERNS.some((p) => text.includes(p))) {
    return 'An active tenant account is required to access this section.';
  }
  if (MANUAL_ALERT_ACTIVE_ONLY_PATTERNS.some((p) => text.includes(p))) {
    return 'Manual rent alerts can only be sent to active tenants.';
  }
  if (ALERT_BILL_INVALID_PATTERNS.some((p) => text.includes(p))) {
    return 'The linked bill is invalid or has been voided.';
  }
  if (EXPENSE_VOIDED_EDIT_PATTERNS.some((p) => text.includes(p))) {
    return 'Voided expenses are read-only and cannot be edited.';
  }
  if (EXPENSE_NOT_FOUND_PATTERNS.some((p) => text.includes(p))) {
    return 'The requested expense could not be found.';
  }
  if (INVALID_RECEIPT_PATH_PATTERNS.some((p) => text.includes(p))) {
    return 'Invalid receipt file reference. Please re-upload the receipt.';
  }
  if (REPORT_RANGE_PATTERNS.some((p) => text.includes(p))) {
    return 'Choose a valid report date range (end date on or after start date, up to 5 years).';
  }
  if (STORAGE_NOT_FOUND_PATTERNS.some((p) => text.includes(p))) {
    return 'Receipt storage is unavailable or the receipt file could not be found.';
  }
  if (STORAGE_LIMIT_PATTERNS.some((p) => text.includes(p))) {
    return 'Receipt file exceeds the 5 MB upload limit.';
  }
  if (STORAGE_MIME_PATTERNS.some((p) => text.includes(p))) {
    return 'Receipt file format is not supported. Use JPEG, PNG, WebP, or PDF.';
  }
  if (ANNOUNCEMENT_NOT_FOUND_PATTERNS.some((p) => text.includes(p))) {
    return 'The requested announcement could not be found.';
  }
  if (ANNOUNCEMENT_EXPIRY_PATTERNS.some((p) => text.includes(p))) {
    return 'Announcement expiry must be in the future.';
  }
  if (AUTH_PATTERNS.some((p) => text.includes(p))) {
    return 'Authentication failed. Please sign in and try again.';
  }
  return 'Something went wrong. Please try again later.';
}
