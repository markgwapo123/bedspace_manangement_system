import type {
  LandlordDashboardSummary,
  LandlordProfileInput,
  LandlordProfileRecord,
  LandlordSubscriptionDetails,
  LandlordTransactionRecord,
  PublishedAnnouncement,
} from '../types/landlord';
import type { SubscriptionStatus } from '../types/database';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

export const COMMON_TIMEZONES = [
  'Asia/Manila',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Australia/Sydney',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
] as const;

export function validateLandlordProfileInput(
  input: LandlordProfileInput,
): string | null {
  const businessName = input.businessName.trim();
  const contactEmail = input.contactEmail?.trim() ?? '';
  const contactPhone = input.contactPhone?.trim() ?? '';
  const address = input.address?.trim() ?? '';
  const timezone = input.timezone.trim();

  if (!businessName) return 'Boarding house / business name is required.';
  if (businessName.length > 150) {
    return 'Business name must be 150 characters or fewer.';
  }
  if (contactEmail) {
    if (contactEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return 'Enter a valid contact email address.';
    }
  }
  if (contactPhone.length > 40) {
    return 'Contact number must be 40 characters or fewer.';
  }
  if (address.length > 300) {
    return 'Address must be 300 characters or fewer.';
  }
  if (!timezone) return 'Timezone is required.';
  return null;
}

export function validatePasswordChange(
  newPassword: string,
  confirmPassword: string,
): string | null {
  if (newPassword.length < 8) {
    return 'New password must be at least 8 characters.';
  }
  if (newPassword.trim().length === 0) {
    return 'New password cannot be blank spaces.';
  }
  if (newPassword.length > 128) {
    return 'New password must be 128 characters or fewer.';
  }
  if (newPassword !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function formatDateInTimezone(
  isoDate: string,
  timeZone?: string | null,
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat(undefined, { timeZone }).format(date);
    } catch {
      return date.toLocaleDateString();
    }
  }
  return date.toLocaleDateString();
}

export function getSubscriptionCountdown(
  sub: {
    readonly status: SubscriptionStatus;
    readonly active: boolean;
    readonly trialEndsAt: string;
    readonly currentPeriodEndsAt: string | null;
  },
  now: Date = new Date(),
): {
  readonly expired: boolean;
  readonly daysRemaining: number;
  readonly targetDate: string | null;
} {
  if (sub.status === 'DISABLED' || !sub.active) {
    const target =
      sub.status === 'TRIAL'
        ? sub.trialEndsAt
        : (sub.currentPeriodEndsAt ?? sub.trialEndsAt);
    return { expired: true, daysRemaining: 0, targetDate: target };
  }

  const targetDate =
    sub.status === 'TRIAL' ? sub.trialEndsAt : sub.currentPeriodEndsAt;
  if (!targetDate) {
    return { expired: false, daysRemaining: 0, targetDate: null };
  }

  const diffMs = new Date(targetDate).getTime() - now.getTime();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { expired: true, daysRemaining: 0, targetDate };
  }

  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { expired: false, daysRemaining, targetDate };
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function parseLandlordDashboardSummary(
  raw: unknown,
): LandlordDashboardSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.total_properties === undefined) return null;

  return {
    totalProperties: toNumber(r.total_properties),
    totalRooms: toNumber(r.total_rooms),
    occupiedRooms: toNumber(r.occupied_rooms),
    availableRooms: toNumber(r.available_rooms),
    fullRooms: toNumber(r.full_rooms),
    maintenanceRooms: toNumber(r.maintenance_rooms),
    activeTenants: toNumber(r.active_tenants),
    paidBills: toNumber(r.paid_bills),
    partialBills: toNumber(r.partial_bills),
    unpaidBills: toNumber(r.unpaid_bills),
    overdueBills: toNumber(r.overdue_bills),
    totalRentCollected: toNumber(r.total_rent_collected),
    outstandingBalance: toNumber(r.outstanding_balance),
  };
}

export async function fetchLandlordDashboardSummary(): Promise<{
  data: LandlordDashboardSummary | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_get_dashboard_summary');
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parseLandlordDashboardSummary(data);
    if (!parsed) {
      return { data: null, error: 'Unable to load dashboard summary.' };
    }
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function fetchPublishedAnnouncements(): Promise<{
  data: PublishedAnnouncement[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('announcements')
      .select('id, title, body, published_at')
      .order('published_at', { ascending: false })
      .limit(5);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        publishedAt: row.published_at,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchOwnSubscriptionAndTransactions(): Promise<{
  subscription: LandlordSubscriptionDetails | null;
  transactions: LandlordTransactionRecord[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      subscription: null,
      transactions: [],
      error: 'Supabase is not configured.',
    };
  }

  try {
    const [subRes, txRes] = await Promise.all([
      client
        .from('subscriptions')
        .select(
          'id, plan_name, status, trial_starts_at, trial_ends_at, current_period_starts_at, current_period_ends_at, notes',
        )
        .maybeSingle(),
      client
        .from('platform_transactions')
        .select(
          'id, amount, currency, transaction_type, reference_number, notes, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (subRes.error) {
      return {
        subscription: null,
        transactions: [],
        error: toSafeErrorMessage(subRes.error),
      };
    }

    const subscription: LandlordSubscriptionDetails | null = subRes.data
      ? {
          id: subRes.data.id,
          planName: subRes.data.plan_name,
          status: subRes.data.status,
          trialStartsAt: subRes.data.trial_starts_at,
          trialEndsAt: subRes.data.trial_ends_at,
          currentPeriodStartsAt: subRes.data.current_period_starts_at,
          currentPeriodEndsAt: subRes.data.current_period_ends_at,
          notes: subRes.data.notes,
        }
      : null;

    const transactions: LandlordTransactionRecord[] = txRes.error
      ? []
      : (txRes.data ?? []).map((tx) => ({
          id: tx.id,
          amount: toNumber(tx.amount),
          currency: tx.currency,
          transactionType: tx.transaction_type,
          referenceNumber: tx.reference_number,
          notes: tx.notes,
          createdAt: tx.created_at,
        }));

    return {
      subscription,
      transactions,
      error: txRes.error ? toSafeErrorMessage(txRes.error) : null,
    };
  } catch (error) {
    return {
      subscription: null,
      transactions: [],
      error: toSafeErrorMessage(error),
    };
  }
}

export async function fetchOwnLandlordProfile(): Promise<{
  data: LandlordProfileRecord | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('landlord_profiles')
      .select('id, business_name, contact_email, contact_phone, address, timezone')
      .maybeSingle();
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    if (!data) return { data: null, error: null };
    return {
      data: {
        id: data.id,
        businessName: data.business_name,
        contactEmail: data.contact_email,
        contactPhone: data.contact_phone,
        address: data.address,
        timezone: data.timezone,
      },
      error: null,
    };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function updateOwnLandlordProfile(
  input: LandlordProfileInput,
): Promise<{ error: string | null }> {
  const validationError = validateLandlordProfileInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_update_profile', {
      p_business_name: input.businessName.trim(),
      p_contact_email: input.contactEmail?.trim() || null,
      p_contact_phone: input.contactPhone?.trim() || null,
      p_address: input.address?.trim() || null,
      p_timezone: input.timezone.trim(),
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function changeOwnPassword(
  newPassword: string,
  confirmPassword: string,
): Promise<{ error: string | null }> {
  const validationError = validatePasswordChange(newPassword, confirmPassword);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.auth.updateUser({ password: newPassword });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}
