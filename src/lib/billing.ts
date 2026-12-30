import type {
  BillCreateInput,
  LandlordBillRow,
  LandlordPaymentRow,
  PaymentAllocationDetail,
  PaymentAllocationInput,
  RecordPaymentInput,
} from '../types/billing';
import type { BillStatus, PaymentMethod, TenantStatus } from '../types/database';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

export const PAYMENT_METHODS: readonly {
  readonly value: PaymentMethod;
  readonly label: string;
}[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'GCASH', label: 'GCash' },
  { value: 'MAYA', label: 'Maya' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CHECK', label: 'Check' },
  { value: 'OTHER', label: 'Other' },
];

const VALID_BILL_STATUSES = new Set<BillStatus>([
  'UNPAID',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'VOID',
]);

const VALID_TENANT_STATUSES = new Set<TenantStatus>([
  'PENDING_INVITE',
  'ACTIVE',
  'MOVED_OUT',
]);

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'CASH',
  'BANK_TRANSFER',
  'GCASH',
  'MAYA',
  'CHECK',
  'OTHER',
]);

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

function hasAtMostTwoDecimals(value: number): boolean {
  return Number.isFinite(value) && Number(value.toFixed(2)) === value;
}

function toCents(amount: number): number {
  return Math.round(amount * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function validateBillCreateInput(input: BillCreateInput): string | null {
  if (!input.tenantId.trim()) return 'Select an active tenant.';
  if (!isValidIsoCalendarDate(input.billingPeriodStart)) {
    return 'Enter a valid billing period start date.';
  }
  if (!isValidIsoCalendarDate(input.billingPeriodEnd)) {
    return 'Enter a valid billing period end date.';
  }
  if (input.billingPeriodEnd < input.billingPeriodStart) {
    return 'Billing period end date cannot be earlier than start date.';
  }
  if (!isValidIsoCalendarDate(input.dueDate)) {
    return 'Enter a valid due date.';
  }
  if (!Number.isFinite(input.baseRent) || input.baseRent < 0) {
    return 'Base rent must be 0 or greater.';
  }
  if (input.baseRent > 9_999_999_999.99) {
    return 'Base rent exceeds maximum allowed value.';
  }
  if (!hasAtMostTwoDecimals(input.baseRent)) {
    return 'Base rent may have at most 2 decimal places.';
  }
  if (
    !Number.isFinite(input.adjustments) ||
    input.adjustments < -9_999_999_999.99 ||
    input.adjustments > 9_999_999_999.99
  ) {
    return 'Enter a valid adjustments amount.';
  }
  if (!hasAtMostTwoDecimals(input.adjustments)) {
    return 'Adjustments may have at most 2 decimal places.';
  }
  const totalCents = toCents(input.baseRent) + toCents(input.adjustments);
  if (totalCents <= 0 || totalCents > 999_999_999_999) {
    return 'Total amount due must be greater than 0.';
  }
  if (input.notes && input.notes.trim().length > 500) {
    return 'Notes must be 500 characters or fewer.';
  }
  return null;
}

export function computeAutoFifoAllocations(
  bills: readonly LandlordBillRow[],
  amount: number,
): PaymentAllocationInput[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  const openSorted = bills
    .filter((b) => b.effectiveStatus !== 'VOID' && b.balance > 0)
    .slice()
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.billingPeriodStart !== b.billingPeriodStart) {
        return a.billingPeriodStart.localeCompare(b.billingPeriodStart);
      }
      return a.id.localeCompare(b.id);
    });

  let remainingCents = toCents(amount);
  const result: PaymentAllocationInput[] = [];

  for (const bill of openSorted) {
    if (remainingCents <= 0) break;
    const balanceCents = toCents(bill.balance);
    if (balanceCents <= 0) continue;
    const applyCents = Math.min(remainingCents, balanceCents);
    result.push({ billId: bill.id, amount: fromCents(applyCents) });
    remainingCents -= applyCents;
  }

  return result;
}

export function validateRecordPaymentInput(
  input: RecordPaymentInput,
): string | null {
  if (!input.tenantId.trim()) return 'Select a tenant.';
  if (!isValidIsoCalendarDate(input.paymentDate)) {
    return 'Enter a valid payment date.';
  }
  if (!VALID_PAYMENT_METHODS.has(input.method)) {
    return 'Select a valid payment method.';
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return 'Payment amount must be greater than 0.';
  }
  if (input.amount > 9_999_999_999.99) {
    return 'Payment amount exceeds maximum allowed value.';
  }
  if (!hasAtMostTwoDecimals(input.amount)) {
    return 'Payment amount may have at most 2 decimal places.';
  }
  if (input.referenceNumber && input.referenceNumber.trim().length > 120) {
    return 'Reference number must be 120 characters or fewer.';
  }
  if (input.notes && input.notes.trim().length > 500) {
    return 'Notes must be 500 characters or fewer.';
  }

  if (input.allocations !== undefined && input.allocations !== null) {
    if (input.allocations.length === 0) {
      return 'Select at least one bill to allocate this payment.';
    }
    const seen = new Set<string>();
    let sumCents = 0;
    for (const alloc of input.allocations) {
      const bid = alloc.billId.trim();
      if (!bid) return 'Each allocation must specify a bill.';
      if (seen.has(bid)) return 'Duplicate bill selected in allocations.';
      seen.add(bid);
      if (
        !Number.isFinite(alloc.amount) ||
        alloc.amount <= 0 ||
        !hasAtMostTwoDecimals(alloc.amount)
      ) {
        return 'Each allocated amount must be greater than 0 with at most 2 decimal places.';
      }
      sumCents += toCents(alloc.amount);
    }
    if (sumCents !== toCents(input.amount)) {
      return 'Allocated bill amounts must match the total payment amount.';
    }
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

export function parseLandlordBills(raw: unknown): LandlordBillRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LandlordBillRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.tenant_id !== 'string' ||
      typeof r.property_id !== 'string' ||
      typeof r.room_id !== 'string'
    ) {
      continue;
    }

    const status: BillStatus = VALID_BILL_STATUSES.has(r.status as BillStatus)
      ? (r.status as BillStatus)
      : 'UNPAID';
    const effectiveStatus: BillStatus = VALID_BILL_STATUSES.has(
      r.effective_status as BillStatus,
    )
      ? (r.effective_status as BillStatus)
      : status;
    const tenantStatus: TenantStatus = VALID_TENANT_STATUSES.has(
      r.tenant_status as TenantStatus,
    )
      ? (r.tenant_status as TenantStatus)
      : 'ACTIVE';

    rows.push({
      id: r.id,
      tenantId: r.tenant_id,
      tenantName: typeof r.tenant_name === 'string' ? r.tenant_name : '',
      tenantEmail: typeof r.tenant_email === 'string' ? r.tenant_email : '',
      tenantStatus,
      propertyId: r.property_id,
      propertyName: typeof r.property_name === 'string' ? r.property_name : '',
      roomId: r.room_id,
      roomNumber: typeof r.room_number === 'string' ? r.room_number : '',
      billingPeriodStart:
        typeof r.billing_period_start === 'string'
          ? r.billing_period_start
          : '',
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
    });
  }

  return rows;
}

export function parseLandlordPayments(raw: unknown): LandlordPaymentRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LandlordPaymentRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.tenant_id !== 'string') continue;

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
      tenantId: r.tenant_id,
      tenantName: typeof r.tenant_name === 'string' ? r.tenant_name : '',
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

export async function fetchLandlordBills(filters?: {
  readonly propertyId?: string | null;
  readonly tenantId?: string | null;
}): Promise<{ data: LandlordBillRow[]; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_bills', {
      p_property_id: filters?.propertyId ?? null,
      p_tenant_id: filters?.tenantId ?? null,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseLandlordBills(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function createLandlordBill(
  input: BillCreateInput,
): Promise<{ error: string | null }> {
  const validationError = validateBillCreateInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_create_bill', {
      p_tenant_id: input.tenantId.trim(),
      p_billing_period_start: input.billingPeriodStart,
      p_billing_period_end: input.billingPeriodEnd,
      p_due_date: input.dueDate,
      p_base_rent: input.baseRent,
      p_adjustments: input.adjustments,
      p_notes: input.notes?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function generateMonthlyBills(
  billingMonthIso: string,
  propertyId?: string | null,
): Promise<{
  createdCount: number;
  skippedCount: number;
  error: string | null;
}> {
  if (!isValidIsoCalendarDate(billingMonthIso)) {
    return {
      createdCount: 0,
      skippedCount: 0,
      error: 'Select a valid billing month.',
    };
  }
  const client = getSupabaseClient();
  if (!client) {
    return {
      createdCount: 0,
      skippedCount: 0,
      error: 'Supabase is not configured.',
    };
  }
  try {
    const { data, error } = await client.rpc(
      'landlord_generate_monthly_bills',
      {
        p_billing_month: billingMonthIso,
        p_property_id: propertyId || null,
      },
    );
    if (error) {
      return {
        createdCount: 0,
        skippedCount: 0,
        error: toSafeErrorMessage(error),
      };
    }
    const r = (data && typeof data === 'object'
      ? data
      : {}) as Record<string, unknown>;
    return {
      createdCount: toNumber(r.created_count),
      skippedCount: toNumber(r.skipped_count),
      error: null,
    };
  } catch (error) {
    return {
      createdCount: 0,
      skippedCount: 0,
      error: toSafeErrorMessage(error),
    };
  }
}

export async function voidLandlordBill(
  billId: string,
  reason?: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };
  try {
    const { error } = await client.rpc('landlord_void_bill', {
      p_bill_id: billId,
      p_reason: reason?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function fetchLandlordPayments(tenantId?: string | null): Promise<{
  data: LandlordPaymentRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_payments', {
      p_tenant_id: tenantId ?? null,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseLandlordPayments(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function recordLandlordPayment(
  input: RecordPaymentInput,
): Promise<{ error: string | null }> {
  const validationError = validateRecordPaymentInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  const allocPayload =
    input.allocations && input.allocations.length > 0
      ? input.allocations.map((a) => ({
          bill_id: a.billId.trim(),
          amount: Number(a.amount.toFixed(2)),
        }))
      : null;

  try {
    const { error } = await client.rpc('landlord_record_payment', {
      p_tenant_id: input.tenantId.trim(),
      p_amount: input.amount,
      p_payment_date: input.paymentDate,
      p_method: input.method,
      p_reference_number: input.referenceNumber?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_allocations: allocPayload,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function reverseLandlordPayment(
  paymentId: string,
  reason: string,
): Promise<{ error: string | null }> {
  const trimmed = reason.trim();
  if (!trimmed) return { error: 'Reversal reason is required.' };
  if (trimmed.length > 500) {
    return { error: 'Reversal reason must be 500 characters or fewer.' };
  }

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_reverse_payment', {
      p_payment_id: paymentId,
      p_reason: trimmed,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}
