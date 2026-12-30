import type { PaymentAllocationDetail } from '../types/billing';
import type {
  AccountStatus,
  BillStatus,
  NotificationType,
  PaymentMethod,
  TenantStatus,
} from '../types/database';
import type {
  TenantActiveTenancy,
  TenantBillRow,
  TenantOverviewData,
  TenantPaymentRow,
  TenantProfileUpdateInput,
  TenantRecentNotification,
} from '../types/tenantPortal';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_BILL_STATUSES = new Set<BillStatus>([
  'UNPAID',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'VOID',
]);

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'CASH',
  'BANK_TRANSFER',
  'GCASH',
  'MAYA',
  'CHECK',
  'OTHER',
]);

const VALID_NOTIFICATION_TYPES = new Set<NotificationType>([
  'UPCOMING_5D',
  'DUE_TODAY',
  'OVERDUE_DAILY',
  'MANUAL_ALERT',
]);

const VALID_TENANT_STATUSES = new Set<TenantStatus>([
  'PENDING_INVITE',
  'ACTIVE',
  'MOVED_OUT',
]);

const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>([
  'ACTIVE',
  'SUSPENDED',
  'DISABLED',
]);

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function validateTenantProfileUpdateInput(
  input: TenantProfileUpdateInput,
): string | null {
  if (input.phone && input.phone.trim().length > 40) {
    return 'Phone number must be 40 characters or fewer.';
  }
  if (input.address && input.address.trim().length > 300) {
    return 'Address must be 300 characters or fewer.';
  }
  if (input.emergencyContact && input.emergencyContact.trim().length > 200) {
    return 'Emergency contact must be 200 characters or fewer.';
  }
  return null;
}

function parseSingleBill(raw: unknown): TenantBillRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;

  const status: BillStatus = VALID_BILL_STATUSES.has(r.status as BillStatus)
    ? (r.status as BillStatus)
    : 'UNPAID';
  const effectiveStatus: BillStatus = VALID_BILL_STATUSES.has(
    r.effective_status as BillStatus,
  )
    ? (r.effective_status as BillStatus)
    : status;

  return {
    id: r.id,
    propertyName: typeof r.property_name === 'string' ? r.property_name : '',
    roomNumber: typeof r.room_number === 'string' ? r.room_number : '',
    billingPeriodStart:
      typeof r.billing_period_start === 'string' ? r.billing_period_start : '',
    billingPeriodEnd:
      typeof r.billing_period_end === 'string' ? r.billing_period_end : '',
    dueDate: typeof r.due_date === 'string' ? r.due_date : '',
    baseRent:
      r.base_rent === null || r.base_rent === undefined
        ? null
        : toNumber(r.base_rent),
    adjustments: toNumber(r.adjustments),
    amountDue: toNumber(r.amount_due),
    amountPaid: toNumber(r.amount_paid),
    balance: toNumber(r.balance),
    status,
    effectiveStatus,
    daysOverdue: Math.max(0, Math.trunc(toNumber(r.days_overdue))),
    notes: typeof r.notes === 'string' ? r.notes : null,
    createdAt: typeof r.created_at === 'string' ? r.created_at : '',
  };
}

export function parseTenantBills(raw: unknown): TenantBillRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: TenantBillRow[] = [];
  for (const item of raw) {
    const parsed = parseSingleBill(item);
    if (parsed) rows.push(parsed);
  }
  return rows;
}

export function parseTenantPayments(raw: unknown): TenantPaymentRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: TenantPaymentRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string') continue;

    const method: PaymentMethod = VALID_PAYMENT_METHODS.has(
      r.method as PaymentMethod,
    )
      ? (r.method as PaymentMethod)
      : 'OTHER';

    const allocations: PaymentAllocationDetail[] = Array.isArray(r.allocations)
      ? r.allocations
          .filter(
            (a): a is Record<string, unknown> =>
              Boolean(a && typeof a === 'object'),
          )
          .filter(
            (a) => typeof a.id === 'string' && typeof a.bill_id === 'string',
          )
          .map((a) => ({
            id: a.id as string,
            billId: a.bill_id as string,
            billingPeriodStart:
              typeof a.billing_period_start === 'string'
                ? a.billing_period_start
                : '',
            billingPeriodEnd:
              typeof a.billing_period_end === 'string'
                ? a.billing_period_end
                : '',
            dueDate: typeof a.due_date === 'string' ? a.due_date : '',
            amountAllocated: toNumber(a.amount_allocated),
          }))
      : [];

    rows.push({
      id: r.id,
      propertyName:
        typeof r.property_name === 'string' ? r.property_name : undefined,
      amount: toNumber(r.amount),
      paymentDate: typeof r.payment_date === 'string' ? r.payment_date : '',
      method,
      referenceNumber:
        typeof r.reference_number === 'string' ? r.reference_number : null,
      notes: typeof r.notes === 'string' ? r.notes : null,
      isReversal: Boolean(r.is_reversal),
      reversesPaymentId:
        typeof r.reverses_payment_id === 'string'
          ? r.reverses_payment_id
          : null,
      isReversed: Boolean(r.is_reversed),
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
      allocations,
    });
  }

  return rows;
}

export function parseTenantOverview(raw: unknown): TenantOverviewData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.profile || typeof r.profile !== 'object') return null;
  const p = r.profile as Record<string, unknown>;
  if (typeof p.full_name !== 'string' || typeof p.email !== 'string') {
    return null;
  }

  const accountStatus: AccountStatus = VALID_ACCOUNT_STATUSES.has(
    p.account_status as AccountStatus,
  )
    ? (p.account_status as AccountStatus)
    : 'ACTIVE';

  let activeTenancy: TenantActiveTenancy | null = null;
  if (r.active_tenancy && typeof r.active_tenancy === 'object') {
    const t = r.active_tenancy as Record<string, unknown>;
    const prop =
      t.property && typeof t.property === 'object'
        ? (t.property as Record<string, unknown>)
        : null;
    if (
      typeof t.tenant_id === 'string' &&
      prop &&
      typeof prop.id === 'string' &&
      typeof prop.name === 'string'
    ) {
      const rm =
        t.room && typeof t.room === 'object'
          ? (t.room as Record<string, unknown>)
          : null;
      activeTenancy = {
        tenantId: t.tenant_id,
        status: VALID_TENANT_STATUSES.has(t.status as TenantStatus)
          ? (t.status as TenantStatus)
          : 'ACTIVE',
        moveInDate: typeof t.move_in_date === 'string' ? t.move_in_date : '',
        rentDueDay: typeof t.rent_due_day === 'number' ? t.rent_due_day : null,
        monthlyRent: toNumber(t.monthly_rent),
        securityDeposit: toNumber(t.security_deposit),
        phone: typeof t.phone === 'string' ? t.phone : null,
        address: typeof t.address === 'string' ? t.address : null,
        emergencyContact:
          typeof t.emergency_contact === 'string' ? t.emergency_contact : null,
        landlordSubscriptionActive: Boolean(t.landlord_subscription_active),
        property: {
          id: prop.id,
          name: prop.name,
          address: typeof prop.address === 'string' ? prop.address : '',
          description:
            typeof prop.description === 'string' ? prop.description : null,
          contactPhone:
            typeof prop.contact_phone === 'string' ? prop.contact_phone : null,
          contactEmail:
            typeof prop.contact_email === 'string' ? prop.contact_email : null,
          timezone:
            typeof prop.timezone === 'string' ? prop.timezone : 'Asia/Manila',
        },
        room:
          rm && typeof rm.id === 'string' && typeof rm.room_number === 'string'
            ? {
                id: rm.id,
                roomNumber: rm.room_number,
                roomType: typeof rm.room_type === 'string' ? rm.room_type : '',
                capacity: toNumber(rm.capacity),
                monthlyRate: toNumber(rm.monthly_rate),
                description:
                  typeof rm.description === 'string' ? rm.description : null,
              }
            : null,
      };
    }
  }

  const s =
    r.summary && typeof r.summary === 'object'
      ? (r.summary as Record<string, unknown>)
      : {};

  const recentNotifications: TenantRecentNotification[] = Array.isArray(
    r.recent_notifications,
  )
    ? r.recent_notifications
        .filter(
          (n): n is Record<string, unknown> =>
            Boolean(n && typeof n === 'object'),
        )
        .filter(
          (n) =>
            typeof n.id === 'string' &&
            typeof n.title === 'string' &&
            typeof n.message === 'string',
        )
        .map((n) => ({
          id: n.id as string,
          type: VALID_NOTIFICATION_TYPES.has(n.type as NotificationType)
            ? (n.type as NotificationType)
            : 'MANUAL_ALERT',
          title: n.title as string,
          message: n.message as string,
          readAt: typeof n.read_at === 'string' ? n.read_at : null,
          createdAt: typeof n.created_at === 'string' ? n.created_at : '',
        }))
    : [];

  return {
    profile: {
      fullName: p.full_name,
      email: p.email,
      phone: typeof p.phone === 'string' ? p.phone : null,
      accountStatus,
    },
    activeTenancy,
    summary: {
      totalBilled: toNumber(s.total_billed),
      totalPaid: toNumber(s.total_paid),
      outstandingBalance: toNumber(s.outstanding_balance),
      overdueBills: Math.max(0, Math.trunc(toNumber(s.overdue_bills))),
      openBills: Math.max(0, Math.trunc(toNumber(s.open_bills))),
      unreadNotifications: Math.max(
        0,
        Math.trunc(toNumber(s.unread_notifications)),
      ),
    },
    nextDueBill: parseSingleBill(r.next_due_bill),
    recentNotifications,
  };
}

export async function fetchTenantOverview(): Promise<{
  data: TenantOverviewData | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('tenant_get_portal_overview');
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parseTenantOverview(data);
    if (!parsed) return { data: null, error: 'Unable to load tenant portal.' };
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function fetchTenantBills(): Promise<{
  data: TenantBillRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('tenant_list_bills');
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseTenantBills(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function fetchTenantPayments(): Promise<{
  data: TenantPaymentRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('tenant_list_payments');
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseTenantPayments(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function updateTenantProfile(
  input: TenantProfileUpdateInput,
): Promise<{ error: string | null }> {
  const validationError = validateTenantProfileUpdateInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('tenant_update_profile', {
      p_phone: input.phone?.trim() || null,
      p_address: input.address?.trim() || null,
      p_emergency_contact: input.emergencyContact?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}
