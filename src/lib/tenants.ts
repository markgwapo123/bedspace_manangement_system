import type { InvitationStatus, TenantStatus } from '../types/database';
import type {
  InvitationPreviewResult,
  IssuedInvitationResult,
  LandlordTenantRow,
  TenantCreateInput,
  TenantUpdateInput,
} from '../types/tenant';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_TENANT_STATUSES = new Set<TenantStatus>([
  'PENDING_INVITE',
  'ACTIVE',
  'MOVED_OUT',
]);

const VALID_INV_STATUSES = new Set<InvitationStatus>([
  'PENDING',
  'ACCEPTED',
  'EXPIRED',
  'REVOKED',
]);

function validateMoneyField(value: number, label: string): string | null {
  if (!Number.isFinite(value)) return `Enter a valid ${label.toLowerCase()}.`;
  if (value < 0) return `${label} cannot be negative.`;
  if (value > 9_999_999_999.99) return `${label} exceeds maximum allowed value.`;
  if (Number(value.toFixed(2)) !== value) {
    return `${label} may have at most 2 decimal places.`;
  }
  return null;
}

function isValidIsoCalendarDate(value: string): boolean {
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function validateSharedTenantFields(input: {
  readonly propertyId: string;
  readonly roomId: string;
  readonly fullName: string;
  readonly moveInDate: string;
  readonly monthlyRent: number;
  readonly securityDeposit: number;
  readonly rentDueDay?: number | null;
  readonly phone?: string;
  readonly address?: string;
  readonly emergencyContact?: string;
}): string | null {
  const fullName = input.fullName.trim();
  if (!fullName) return 'Tenant full name is required.';
  if (fullName.length > 120) return 'Tenant full name must be 120 characters or fewer.';
  if (!input.propertyId.trim()) return 'Select a property.';
  if (!input.roomId.trim()) return 'Select a room.';
  if (!isValidIsoCalendarDate(input.moveInDate)) {
    return 'Enter a valid move-in date.';
  }
  if (
    input.rentDueDay !== undefined &&
    input.rentDueDay !== null &&
    (!Number.isInteger(input.rentDueDay) ||
      input.rentDueDay < 1 ||
      input.rentDueDay > 31)
  ) {
    return 'Rent due day must be between 1 and 31.';
  }
  const rentErr = validateMoneyField(input.monthlyRent, 'Monthly rent');
  if (rentErr) return rentErr;
  const depErr = validateMoneyField(input.securityDeposit, 'Security deposit');
  if (depErr) return depErr;

  if (input.phone && input.phone.trim().length > 40) {
    return 'Phone must be 40 characters or fewer.';
  }
  if (input.address && input.address.trim().length > 300) {
    return 'Address must be 300 characters or fewer.';
  }
  if (input.emergencyContact && input.emergencyContact.trim().length > 200) {
    return 'Emergency contact must be 200 characters or fewer.';
  }
  return null;
}

export function validateTenantCreateInput(input: TenantCreateInput): string | null {
  const sharedErr = validateSharedTenantFields(input);
  if (sharedErr) return sharedErr;

  const email = input.email.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid tenant email address.';
  }
  return null;
}

export function validateTenantUpdateInput(input: TenantUpdateInput): string | null {
  if (!input.tenantId.trim()) return 'Tenant ID is required.';
  return validateSharedTenantFields(input);
}

export function buildActivationUrl(
  token: string,
  origin: string = typeof window !== 'undefined' ? window.location.origin : '',
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/activate?token=${encodeURIComponent(token)}`;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function parseLandlordTenants(raw: unknown): LandlordTenantRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LandlordTenantRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.property_id !== 'string' ||
      typeof r.full_name !== 'string' ||
      typeof r.email !== 'string'
    ) {
      continue;
    }

    const status: TenantStatus = VALID_TENANT_STATUSES.has(
      r.status as TenantStatus,
    )
      ? (r.status as TenantStatus)
      : 'PENDING_INVITE';

    const latestInvitationStatus: InvitationStatus | null =
      typeof r.latest_invitation_status === 'string' &&
      VALID_INV_STATUSES.has(r.latest_invitation_status as InvitationStatus)
        ? (r.latest_invitation_status as InvitationStatus)
        : null;

    rows.push({
      id: r.id,
      propertyId: r.property_id,
      propertyName: typeof r.property_name === 'string' ? r.property_name : '',
      roomId: typeof r.room_id === 'string' ? r.room_id : null,
      roomNumber: typeof r.room_number === 'string' ? r.room_number : null,
      roomType: typeof r.room_type === 'string' ? r.room_type : null,
      fullName: r.full_name,
      email: r.email,
      phone: typeof r.phone === 'string' ? r.phone : null,
      address: typeof r.address === 'string' ? r.address : null,
      emergencyContact:
        typeof r.emergency_contact === 'string' ? r.emergency_contact : null,
      status,
      moveInDate: typeof r.move_in_date === 'string' ? r.move_in_date : '',
      moveOutDate: typeof r.move_out_date === 'string' ? r.move_out_date : null,
      rentDueDay: typeof r.rent_due_day === 'number' ? r.rent_due_day : null,
      monthlyRent: toNumber(r.monthly_rent),
      securityDeposit: toNumber(r.security_deposit),
      outstandingBalance: toNumber(r.outstanding_balance),
      latestInvitationId:
        typeof r.latest_invitation_id === 'string'
          ? r.latest_invitation_id
          : null,
      latestInvitationStatus,
      latestInvitationExpiresAt:
        typeof r.latest_invitation_expires_at === 'string'
          ? r.latest_invitation_expires_at
          : null,
    });
  }

  return rows;
}

export function parseInvitationPreview(raw: unknown): InvitationPreviewResult {
  if (!raw || typeof raw !== 'object') return { valid: false };
  const r = raw as Record<string, unknown>;
  if (
    r.valid !== true ||
    typeof r.tenant_name !== 'string' ||
    typeof r.email !== 'string' ||
    typeof r.property_name !== 'string' ||
    typeof r.room_number !== 'string' ||
    typeof r.expires_at !== 'string'
  ) {
    return { valid: false };
  }

  return {
    valid: true,
    tenantName: r.tenant_name,
    email: r.email,
    propertyName: r.property_name,
    roomNumber: r.room_number,
    expiresAt: r.expires_at,
  };
}

function parseIssuedInvitation(raw: unknown): IssuedInvitationResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.tenant_id !== 'string' ||
    typeof r.invitation_id !== 'string' ||
    typeof r.activation_token !== 'string' ||
    typeof r.expires_at !== 'string'
  ) {
    return null;
  }
  return {
    tenantId: r.tenant_id,
    invitationId: r.invitation_id,
    activationToken: r.activation_token,
    expiresAt: r.expires_at,
  };
}

export async function fetchLandlordTenants(propertyId?: string | null): Promise<{
  data: LandlordTenantRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_tenants', {
      p_property_id: propertyId ?? null,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseLandlordTenants(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function createTenantWithInvitation(
  input: TenantCreateInput,
): Promise<{ data: IssuedInvitationResult | null; error: string | null }> {
  const validationError = validateTenantCreateInput(input);
  if (validationError) return { data: null, error: validationError };

  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };

  try {
    const { data, error } = await client.rpc(
      'landlord_create_tenant_with_invite',
      {
        p_property_id: input.propertyId.trim(),
        p_room_id: input.roomId.trim(),
        p_full_name: input.fullName.trim(),
        p_email: input.email.trim().toLowerCase(),
        p_move_in_date: input.moveInDate,
        p_monthly_rent: input.monthlyRent,
        p_security_deposit: input.securityDeposit,
        p_rent_due_day: input.rentDueDay ?? null,
        p_phone: input.phone?.trim() || null,
        p_address: input.address?.trim() || null,
        p_emergency_contact: input.emergencyContact?.trim() || null,
      },
    );
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parseIssuedInvitation(data);
    if (!parsed) {
      return { data: null, error: 'Unable to read generated invitation link.' };
    }
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function updateLandlordTenant(
  input: TenantUpdateInput,
): Promise<{ error: string | null }> {
  const validationError = validateTenantUpdateInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_update_tenant', {
      p_tenant_id: input.tenantId,
      p_property_id: input.propertyId.trim(),
      p_room_id: input.roomId.trim(),
      p_full_name: input.fullName.trim(),
      p_move_in_date: input.moveInDate,
      p_monthly_rent: input.monthlyRent,
      p_security_deposit: input.securityDeposit,
      p_rent_due_day: input.rentDueDay ?? null,
      p_phone: input.phone?.trim() || null,
      p_address: input.address?.trim() || null,
      p_emergency_contact: input.emergencyContact?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function moveOutLandlordTenant(
  tenantId: string,
  moveOutDate?: string,
  reason?: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_move_out_tenant', {
      p_tenant_id: tenantId,
      p_move_out_date: moveOutDate || null,
      p_reason: reason?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function reissueTenantInvitation(
  tenantId: string,
): Promise<{ data: IssuedInvitationResult | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };

  try {
    const { data, error } = await client.rpc('landlord_reissue_invitation', {
      p_tenant_id: tenantId,
    });
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parseIssuedInvitation(data);
    if (!parsed) {
      return { data: null, error: 'Unable to read reissued invitation link.' };
    }
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function revokeTenantInvitation(
  invitationId: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_revoke_invitation', {
      p_invitation_id: invitationId,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function previewTenantInvitation(token: string): Promise<{
  data: InvitationPreviewResult;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      data: { valid: false },
      error: 'Supabase is not configured.',
    };
  }
  try {
    const { data, error } = await client.rpc('preview_tenant_invitation', {
      p_token: token.trim(),
    });
    if (error) {
      return { data: { valid: false }, error: toSafeErrorMessage(error) };
    }
    return { data: parseInvitationPreview(data), error: null };
  } catch (error) {
    return { data: { valid: false }, error: toSafeErrorMessage(error) };
  }
}

export async function activateNewTenantAccount(
  params: {
    readonly token: string;
    readonly email: string;
    readonly password: string;
  },
  clientOverride?: ReturnType<typeof getSupabaseClient>,
): Promise<{ needsEmailConfirmation: boolean; error: string | null }> {
  const client =
    clientOverride !== undefined ? clientOverride : getSupabaseClient();
  if (!client) {
    return {
      needsEmailConfirmation: false,
      error: 'Supabase is not configured.',
    };
  }

  try {
    const redirectTo = buildActivationUrl(params.token);
    const { data, error: signUpError } = await client.auth.signUp({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      options: {
        emailRedirectTo: redirectTo,
        data: { signup_intent: 'TENANT' },
      },
    });

    if (signUpError) {
      return {
        needsEmailConfirmation: false,
        error: toSafeErrorMessage(signUpError),
      };
    }

    // Supabase returns a fake user with identities: [] for existing accounts when confirmations are enabled
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return {
        needsEmailConfirmation: false,
        error:
          'An account with this email already exists. Use "Sign in to accept" below instead.',
      };
    }

    if (!data.session) {
      return { needsEmailConfirmation: true, error: null };
    }

    const { error: acceptError } = await client.rpc(
      'accept_tenant_invitation',
      { p_token: params.token.trim() },
    );

    if (acceptError) {
      return {
        needsEmailConfirmation: false,
        error: toSafeErrorMessage(acceptError),
      };
    }

    return { needsEmailConfirmation: false, error: null };
  } catch (error) {
    return {
      needsEmailConfirmation: false,
      error: toSafeErrorMessage(error),
    };
  }
}

export async function activateExistingTenantAccount(params: {
  readonly token: string;
  readonly email: string;
  readonly password: string;
}): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error: signInError } = await client.auth.signInWithPassword({
      email: params.email.trim().toLowerCase(),
      password: params.password,
    });
    if (signInError) return { error: toSafeErrorMessage(signInError) };

    const { error: acceptError } = await client.rpc(
      'accept_tenant_invitation',
      { p_token: params.token.trim() },
    );
    return { error: acceptError ? toSafeErrorMessage(acceptError) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function acceptInvitationForSignedInUser(
  token: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('accept_tenant_invitation', {
      p_token: token.trim(),
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function getSignedInSessionEmail(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.user.email ?? null;
  } catch {
    return null;
  }
}
