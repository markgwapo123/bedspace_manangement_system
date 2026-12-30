import type {
  AdminAnnouncementRow,
  AdminAuditLogRow,
  AdminLandlordRow,
  AdminPropertyRow,
  AdminTenantRow,
  AdminTransactionRow,
  PlatformSummary,
  SubscriptionActivationInput,
} from '../types/admin';
import type {
  AccountStatus,
  SubscriptionStatus,
  UserRole,
} from '../types/database';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>([
  'ACTIVE',
  'SUSPENDED',
  'DISABLED',
]);
const VALID_SUB_STATUSES = new Set<SubscriptionStatus>([
  'TRIAL',
  'ACTIVE',
  'EXPIRED',
  'DISABLED',
]);

export function validateSubscriptionActivation(
  input: SubscriptionActivationInput,
): string | null {
  if (!input.landlordId.trim()) return 'Landlord ID is required.';
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 36) {
    return 'Duration must be between 1 and 36 months.';
  }
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    return 'Amount cannot be negative.';
  }
  if (input.amount > 9_999_999_999.99) {
    return 'Amount exceeds maximum allowed value.';
  }
  if (Math.round(input.amount * 100) !== input.amount * 100) {
    return 'Amount may have at most 2 decimal places.';
  }
  const plan = input.planName.trim();
  if (!plan) return 'Plan name is required.';
  if (plan.length > 60) return 'Plan name must be 60 characters or fewer.';
  if (input.referenceNumber && input.referenceNumber.trim().length > 120) {
    return 'Reference number must be 120 characters or fewer.';
  }
  if (input.notes && input.notes.trim().length > 500) {
    return 'Notes must be 500 characters or fewer.';
  }
  return null;
}

export function validateAnnouncementInput(input: {
  readonly title: string;
  readonly body: string;
  readonly expiresAt?: string;
}): string | null {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) return 'Title is required.';
  if (title.length > 160) return 'Title must be 160 characters or fewer.';
  if (!body) return 'Announcement message is required.';
  if (body.length > 4000) return 'Announcement message is too long.';
  if (input.expiresAt && Number.isNaN(Date.parse(input.expiresAt))) {
    return 'Expiration date is invalid.';
  }
  return null;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function parsePlatformSummary(raw: unknown): PlatformSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.total_landlords === undefined) return null;

  const rawByType = Array.isArray(r.transactions_by_type)
    ? r.transactions_by_type
    : [];
  const transactionsByType = rawByType
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .filter((entry) => typeof entry.type === 'string')
    .map((entry) => ({
      type: entry.type as PlatformSummary['transactionsByType'][number]['type'],
      count: toNumber(entry.count),
      amount: toNumber(entry.amount),
    }));

  return {
    totalLandlords: toNumber(r.total_landlords),
    trialSubscriptions: toNumber(r.trial_subscriptions),
    activeSubscriptions: toNumber(r.active_subscriptions),
    expiredOrDisabledSubscriptions: toNumber(r.expired_or_disabled_subscriptions),
    totalProperties: toNumber(r.total_properties),
    totalRooms: toNumber(r.total_rooms),
    activeTenants: toNumber(r.active_tenants),
    totalRevenue: toNumber(r.total_revenue),
    transactionsByType,
  };
}

export function parseAdminLandlords(raw: unknown): AdminLandlordRow[] {
  if (!Array.isArray(raw)) return [];

  const result: AdminLandlordRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.landlord_id !== 'string' ||
      typeof r.user_id !== 'string' ||
      typeof r.business_name !== 'string' ||
      typeof r.owner_email !== 'string'
    ) {
      continue;
    }

    const accountStatus = VALID_ACCOUNT_STATUSES.has(
      r.account_status as AccountStatus,
    )
      ? (r.account_status as AccountStatus)
      : 'DISABLED';

    const subscriptionStatus = VALID_SUB_STATUSES.has(
      r.subscription_status as SubscriptionStatus,
    )
      ? (r.subscription_status as SubscriptionStatus)
      : 'EXPIRED';

    result.push({
      landlordId: r.landlord_id,
      userId: r.user_id,
      businessName: r.business_name,
      ownerName: typeof r.owner_name === 'string' ? r.owner_name : '',
      ownerEmail: r.owner_email,
      accountStatus,
      timezone: typeof r.timezone === 'string' ? r.timezone : 'Asia/Manila',
      subscriptionStatus,
      subscriptionActive: Boolean(r.subscription_active),
      planName: typeof r.plan_name === 'string' ? r.plan_name : 'NONE',
      trialEndsAt: typeof r.trial_ends_at === 'string' ? r.trial_ends_at : null,
      currentPeriodEndsAt:
        typeof r.current_period_ends_at === 'string'
          ? r.current_period_ends_at
          : null,
      propertyCount: toNumber(r.property_count),
      roomCount: toNumber(r.room_count),
      activeTenantCount: toNumber(r.active_tenant_count),
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
    });
  }
  return result;
}

export async function fetchPlatformSummary(): Promise<{
  data: PlatformSummary | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('admin_get_platform_summary');
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parsePlatformSummary(data);
    if (!parsed) {
      return {
        data: null,
        error: 'Unable to parse platform summary response.',
      };
    }
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminLandlords(): Promise<{
  data: AdminLandlordRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('admin_list_landlords');
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseAdminLandlords(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function activateLandlordSubscription(
  input: SubscriptionActivationInput,
): Promise<{ error: string | null }> {
  const validationError = validateSubscriptionActivation(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('admin_activate_subscription', {
      p_landlord_id: input.landlordId,
      p_months: input.months,
      p_plan_name: input.planName.trim(),
      p_amount: input.amount,
      p_reference_number: input.referenceNumber?.trim() || null,
      p_notes: input.notes?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function disableLandlordSubscription(
  landlordId: string,
  reason?: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('admin_disable_subscription', {
      p_landlord_id: landlordId,
      p_reason: reason?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function setUserAccountStatus(
  userId: string,
  accountStatus: AccountStatus,
  reason?: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('admin_set_user_account_status', {
      p_user_id: userId,
      p_account_status: accountStatus,
      p_reason: reason?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminProperties(): Promise<{
  data: AdminPropertyRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('properties')
      .select('id, landlord_id, name, address, timezone, is_active, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        landlordId: row.landlord_id,
        name: row.name,
        address: row.address,
        timezone: row.timezone,
        isActive: row.is_active,
        createdAt: row.created_at,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminTenants(): Promise<{
  data: AdminTenantRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('tenants')
      .select('id, landlord_id, full_name, email, status, monthly_rent, move_in_date')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        landlordId: row.landlord_id,
        fullName: row.full_name,
        email: row.email,
        status: row.status,
        monthlyRent: Number(row.monthly_rent),
        moveInDate: row.move_in_date,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminTransactions(): Promise<{
  data: AdminTransactionRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('platform_transactions')
      .select(
        'id, landlord_id, amount, currency, transaction_type, reference_number, notes, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        landlordId: row.landlord_id,
        amount: Number(row.amount),
        currency: row.currency,
        transactionType: row.transaction_type,
        referenceNumber: row.reference_number,
        notes: row.notes,
        createdAt: row.created_at,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminAuditLogs(limit = 50): Promise<{
  data: AdminAuditLogRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('audit_logs')
      .select('id, actor_role, action, entity_type, entity_id, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        actorRole: row.actor_role,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        metadata: row.metadata,
        createdAt: row.created_at,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchAdminAnnouncements(): Promise<{
  data: AdminAnnouncementRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client
      .from('announcements')
      .select(
        'id, title, body, target_role, is_published, published_at, expires_at, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return {
      data: (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        targetRole: row.target_role,
        isPublished: row.is_published,
        publishedAt: row.published_at,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
      error: null,
    };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function createAdminAnnouncement(input: {
  readonly title: string;
  readonly body: string;
  readonly targetRole: UserRole | null;
  readonly isPublished: boolean;
  readonly expiresAt?: string;
  readonly createdBy: string;
}): Promise<{ error: string | null }> {
  const validationError = validateAnnouncementInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.from('announcements').insert({
      title: input.title.trim(),
      body: input.body.trim(),
      target_role: input.targetRole,
      is_published: input.isPublished,
      published_at: input.isPublished ? new Date().toISOString() : null,
      expires_at: input.expiresAt ? new Date(input.expiresAt).toISOString() : null,
      created_by: input.createdBy,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function toggleAnnouncementPublish(
  id: string,
  publish: boolean,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client
      .from('announcements')
      .update({
        is_published: publish,
        published_at: publish ? new Date().toISOString() : null,
      })
      .eq('id', id);
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function deleteAdminAnnouncement(
  id: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.from('announcements').delete().eq('id', id);
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function updateOwnUserProfile(
  userId: string,
  input: { readonly fullName: string; readonly phone?: string },
): Promise<{ error: string | null }> {
  const fullName = input.fullName.trim();
  const phone = input.phone?.trim() ?? '';
  if (!fullName) return { error: 'Full name is required.' };
  if (fullName.length > 120) return { error: 'Full name must be 120 characters or fewer.' };
  if (phone.length > 40) return { error: 'Contact number must be 40 characters or fewer.' };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client
      .from('users')
      .update({
        full_name: fullName,
        phone: phone || null,
      })
      .eq('id', userId);
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}
