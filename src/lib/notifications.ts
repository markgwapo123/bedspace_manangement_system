import type { NotificationStatus, NotificationType } from '../types/database';
import type {
  LandlordNotificationRow,
  ManualAlertInput,
  ReminderRunSummary,
  TenantNotificationRow,
} from '../types/notifications';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_TYPES = new Set<NotificationType>([
  'UPCOMING_5D',
  'DUE_TODAY',
  'OVERDUE_DAILY',
  'MANUAL_ALERT',
]);

const VALID_STATUSES = new Set<NotificationStatus>([
  'PENDING',
  'SENT',
  'CANCELLED',
  'FAILED',
]);

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function validateManualAlertInput(
  input: ManualAlertInput,
): string | null {
  if (!input.tenantId.trim()) return 'Select an active tenant.';
  const title = input.title.trim();
  if (!title) return 'Alert title is required.';
  if (title.length > 120) return 'Alert title must be 120 characters or fewer.';
  const message = input.message.trim();
  if (!message) return 'Alert message is required.';
  if (message.length > 1000) {
    return 'Alert message must be 1000 characters or fewer.';
  }
  return null;
}

export function parseLandlordNotifications(
  raw: unknown,
): LandlordNotificationRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LandlordNotificationRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.tenant_id !== 'string' ||
      typeof r.title !== 'string' ||
      typeof r.message !== 'string'
    ) {
      continue;
    }

    rows.push({
      id: r.id,
      tenantId: r.tenant_id,
      tenantName: typeof r.tenant_name === 'string' ? r.tenant_name : '',
      propertyName: typeof r.property_name === 'string' ? r.property_name : '',
      roomNumber: typeof r.room_number === 'string' ? r.room_number : null,
      billId: typeof r.bill_id === 'string' ? r.bill_id : null,
      billDueDate:
        typeof r.bill_due_date === 'string' ? r.bill_due_date : null,
      billBalance:
        r.bill_balance === null || r.bill_balance === undefined
          ? null
          : toNumber(r.bill_balance),
      type: VALID_TYPES.has(r.type as NotificationType)
        ? (r.type as NotificationType)
        : 'MANUAL_ALERT',
      title: r.title,
      message: r.message,
      status: VALID_STATUSES.has(r.status as NotificationStatus)
        ? (r.status as NotificationStatus)
        : 'SENT',
      sentAt: typeof r.sent_at === 'string' ? r.sent_at : '',
      readAt: typeof r.read_at === 'string' ? r.read_at : null,
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
    });
  }

  return rows;
}

export function parseTenantNotifications(
  raw: unknown,
): TenantNotificationRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: TenantNotificationRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.title !== 'string' ||
      typeof r.message !== 'string'
    ) {
      continue;
    }

    rows.push({
      id: r.id,
      propertyName: typeof r.property_name === 'string' ? r.property_name : '',
      billId: typeof r.bill_id === 'string' ? r.bill_id : null,
      billDueDate:
        typeof r.bill_due_date === 'string' ? r.bill_due_date : null,
      billBalance:
        r.bill_balance === null || r.bill_balance === undefined
          ? null
          : toNumber(r.bill_balance),
      type: VALID_TYPES.has(r.type as NotificationType)
        ? (r.type as NotificationType)
        : 'MANUAL_ALERT',
      title: r.title,
      message: r.message,
      sentAt: typeof r.sent_at === 'string' ? r.sent_at : '',
      readAt: typeof r.read_at === 'string' ? r.read_at : null,
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
    });
  }

  return rows;
}

export function parseReminderRunSummary(raw: unknown): ReminderRunSummary {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  return {
    upcoming5dSent: Math.max(0, Math.trunc(toNumber(r.upcoming_5d_sent))),
    dueTodaySent: Math.max(0, Math.trunc(toNumber(r.due_today_sent))),
    overdueDailySent: Math.max(0, Math.trunc(toNumber(r.overdue_daily_sent))),
    billsMarkedOverdue: Math.max(
      0,
      Math.trunc(toNumber(r.bills_marked_overdue)),
    ),
  };
}

export async function fetchLandlordNotifications(filters?: {
  readonly tenantId?: string | null;
  readonly type?: NotificationType | null;
}): Promise<{ data: LandlordNotificationRow[]; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_notifications', {
      p_tenant_id: filters?.tenantId ?? null,
      p_type: filters?.type ?? null,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseLandlordNotifications(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function sendManualRentAlert(
  input: ManualAlertInput,
): Promise<{ error: string | null }> {
  const validationError = validateManualAlertInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_send_manual_alert', {
      p_tenant_id: input.tenantId.trim(),
      p_title: input.title.trim(),
      p_message: input.message.trim(),
      p_bill_id: input.billId?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function runLandlordDueReminders(): Promise<{
  data: ReminderRunSummary | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_run_due_reminders');
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    return { data: parseReminderRunSummary(data), error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function fetchTenantNotifications(): Promise<{
  data: TenantNotificationRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('tenant_list_notifications');
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseTenantNotifications(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function markTenantNotificationsRead(
  notificationId?: string | null,
): Promise<{ updatedCount: number; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { updatedCount: 0, error: 'Supabase is not configured.' };
  }
  try {
    const { data, error } = await client.rpc('tenant_mark_notifications_read', {
      p_notification_id: notificationId ?? null,
    });
    if (error) return { updatedCount: 0, error: toSafeErrorMessage(error) };
    const r = (data && typeof data === 'object' ? data : {}) as Record<
      string,
      unknown
    >;
    return {
      updatedCount: Math.max(0, Math.trunc(toNumber(r.updated_count))),
      error: null,
    };
  } catch (error) {
    return { updatedCount: 0, error: toSafeErrorMessage(error) };
  }
}
