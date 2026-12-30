import type {
  ExpenseCategorySummaryRow,
  ExpenseFormInput,
  LandlordExpenseRow,
  MonthlyCashflowRow,
  OperationalReportData,
  OutstandingTenantRow,
  PropertyPerformanceRow,
} from '../types/expensesReports';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

export const COMMON_EXPENSE_CATEGORIES = [
  'Utilities',
  'Maintenance',
  'Repairs',
  'Internet',
  'Cleaning & Supplies',
  'Taxes & Permits',
  'Staff & Caretaker',
  'Security',
  'Other',
] as const;

const ALLOWED_RECEIPT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_BUCKET = 'expense-receipts';
const RECEIPT_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$/;

export function isValidReceiptPath(path: string): boolean {
  const trimmed = path.trim();
  return (
    trimmed.length <= 260 &&
    !trimmed.includes('..') &&
    RECEIPT_PATH_REGEX.test(trimmed)
  );
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateReportDateRange(
  startDate: string,
  endDate: string,
): string | null {
  if (!isValidIsoCalendarDate(startDate) || !isValidIsoCalendarDate(endDate)) {
    return 'Select valid start and end dates.';
  }
  if (endDate < startDate) {
    return 'End date cannot be earlier than start date.';
  }
  const diffDays = Math.round(
    (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) /
      (1000 * 60 * 60 * 24),
  );
  if (diffDays > 1830) {
    return 'Report date range cannot exceed 5 years.';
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

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function validateExpenseInput(input: ExpenseFormInput): string | null {
  const category = input.category.trim();
  if (!category) return 'Expense category is required.';
  if (category.length > 80) return 'Category must be 80 characters or fewer.';

  const description = input.description.trim();
  if (!description) return 'Expense description is required.';
  if (description.length > 500) {
    return 'Description must be 500 characters or fewer.';
  }

  if (!isValidIsoCalendarDate(input.expenseDate)) {
    return 'Enter a valid expense date.';
  }

  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return 'Expense amount must be greater than 0.';
  }
  if (input.amount > 9_999_999_999.99) {
    return 'Expense amount exceeds maximum allowed value.';
  }
  if (Number(input.amount.toFixed(2)) !== input.amount) {
    return 'Expense amount may have at most 2 decimal places.';
  }

  return null;
}

export function validateReceiptFile(file: File): string | null {
  if (!ALLOWED_RECEIPT_TYPES.has(file.type)) {
    return 'Receipt must be a JPEG, PNG, WebP, or PDF file.';
  }
  if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
    return 'Receipt file must be 5 MB or smaller.';
  }
  return null;
}

function getFileExtension(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'application/pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}

export function parseLandlordExpenses(raw: unknown): LandlordExpenseRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LandlordExpenseRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.category !== 'string' ||
      typeof r.description !== 'string'
    ) {
      continue;
    }

    rows.push({
      id: r.id,
      propertyId: typeof r.property_id === 'string' ? r.property_id : null,
      propertyName:
        typeof r.property_name === 'string' ? r.property_name : null,
      category: r.category,
      description: r.description,
      amount: toNumber(r.amount),
      expenseDate: typeof r.expense_date === 'string' ? r.expense_date : '',
      receiptPath: typeof r.receipt_path === 'string' ? r.receipt_path : null,
      isVoid: Boolean(r.is_void),
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
      updatedAt: typeof r.updated_at === 'string' ? r.updated_at : '',
    });
  }

  return rows;
}

export function parseOperationalReport(
  raw: unknown,
): OperationalReportData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    !r.financial_summary ||
    typeof r.financial_summary !== 'object' ||
    !r.occupancy_summary ||
    typeof r.occupancy_summary !== 'object'
  ) {
    return null;
  }

  const f = r.financial_summary as Record<string, unknown>;
  const o = r.occupancy_summary as Record<string, unknown>;

  const monthlyTrend: MonthlyCashflowRow[] = Array.isArray(r.monthly_trend)
    ? r.monthly_trend
        .filter(
          (m): m is Record<string, unknown> =>
            Boolean(m && typeof m === 'object' && typeof (m as Record<string, unknown>).month === 'string'),
        )
        .map((m) => ({
          month: m.month as string,
          rentBilled: toNumber(m.rent_billed),
          rentCollected: toNumber(m.rent_collected),
          expenses: toNumber(m.expenses),
          netIncome: toNumber(m.net_income),
        }))
    : [];

  const expensesByCategory: ExpenseCategorySummaryRow[] = Array.isArray(
    r.expenses_by_category,
  )
    ? r.expenses_by_category
        .filter(
          (c): c is Record<string, unknown> =>
            Boolean(c && typeof c === 'object' && typeof (c as Record<string, unknown>).category === 'string'),
        )
        .map((c) => ({
          category: c.category as string,
          count: Math.max(0, Math.trunc(toNumber(c.count))),
          totalAmount: toNumber(c.total_amount),
        }))
    : [];

  const propertyBreakdown: PropertyPerformanceRow[] = Array.isArray(
    r.property_breakdown,
  )
    ? r.property_breakdown
        .filter(
          (p): p is Record<string, unknown> =>
            Boolean(
              p &&
                typeof p === 'object' &&
                typeof (p as Record<string, unknown>).property_id === 'string',
            ),
        )
        .map((p) => ({
          propertyId: p.property_id as string,
          propertyName:
            typeof p.property_name === 'string' ? p.property_name : '',
          activeTenants: Math.max(0, Math.trunc(toNumber(p.active_tenants))),
          totalCapacity: Math.max(0, Math.trunc(toNumber(p.total_capacity))),
          rentBilled: toNumber(p.rent_billed),
          rentCollected: toNumber(p.rent_collected),
          outstandingBalance: toNumber(p.outstanding_balance),
          expenses: toNumber(p.expenses),
          netIncome: toNumber(p.net_income),
        }))
    : [];

  const outstandingTenants: OutstandingTenantRow[] = Array.isArray(
    r.outstanding_tenants,
  )
    ? r.outstanding_tenants
        .filter(
          (t): t is Record<string, unknown> =>
            Boolean(
              t &&
                typeof t === 'object' &&
                typeof (t as Record<string, unknown>).tenant_id === 'string',
            ),
        )
        .map((t) => ({
          tenantId: t.tenant_id as string,
          fullName: typeof t.full_name === 'string' ? t.full_name : '',
          propertyName:
            typeof t.property_name === 'string' ? t.property_name : '',
          roomNumber:
            typeof t.room_number === 'string' ? t.room_number : null,
          openBills: Math.max(0, Math.trunc(toNumber(t.open_bills))),
          overdueBills: Math.max(0, Math.trunc(toNumber(t.overdue_bills))),
          outstandingBalance: toNumber(t.outstanding_balance),
        }))
    : [];

  return {
    financialSummary: {
      rentBilled: toNumber(f.rent_billed),
      rentCollected: toNumber(f.rent_collected),
      totalExpenses: toNumber(f.total_expenses),
      generalExpenses: toNumber(f.general_expenses),
      netIncome: toNumber(f.net_income),
      collectionRatePct: toNumber(f.collection_rate_pct),
      outstandingBalance: toNumber(f.outstanding_balance),
      overdueBalance: toNumber(f.overdue_balance),
    },
    occupancySummary: {
      totalRooms: Math.max(0, Math.trunc(toNumber(o.total_rooms))),
      occupiedRooms: Math.max(0, Math.trunc(toNumber(o.occupied_rooms))),
      availableRooms: Math.max(0, Math.trunc(toNumber(o.available_rooms))),
      fullRooms: Math.max(0, Math.trunc(toNumber(o.full_rooms))),
      maintenanceRooms: Math.max(0, Math.trunc(toNumber(o.maintenance_rooms))),
      totalCapacity: Math.max(0, Math.trunc(toNumber(o.total_capacity))),
      activeTenants: Math.max(0, Math.trunc(toNumber(o.active_tenants))),
      occupancyRatePct: toNumber(o.occupancy_rate_pct),
    },
    monthlyTrend,
    expensesByCategory,
    propertyBreakdown,
    outstandingTenants,
  };
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw);
  // Neutralize spreadsheet formula injection including leading whitespace/newlines
  const safe = /^[\t\r\n]|^\s*[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildOperationalReportCsv(
  report: OperationalReportData,
  startDate: string,
  endDate: string,
): string {
  const lines: string[] = [];
  lines.push(
    `BoardMate Operational Report,${escapeCsvCell(startDate)},to,${escapeCsvCell(endDate)}`,
  );
  lines.push('');
  lines.push('Monthly Cashflow');
  lines.push('Month,Rent Billed,Rent Collected,Expenses,Net Income');
  for (const m of report.monthlyTrend) {
    lines.push(
      [
        escapeCsvCell(m.month),
        m.rentBilled.toFixed(2),
        m.rentCollected.toFixed(2),
        m.expenses.toFixed(2),
        m.netIncome.toFixed(2),
      ].join(','),
    );
  }
  lines.push('');
  lines.push('Property Breakdown');
  lines.push(
    'Property,Active Tenants,Capacity,Rent Billed,Rent Collected,Outstanding Balance,Expenses,Net Income',
  );
  for (const p of report.propertyBreakdown) {
    lines.push(
      [
        escapeCsvCell(p.propertyName),
        p.activeTenants,
        p.totalCapacity,
        p.rentBilled.toFixed(2),
        p.rentCollected.toFixed(2),
        p.outstandingBalance.toFixed(2),
        p.expenses.toFixed(2),
        p.netIncome.toFixed(2),
      ].join(','),
    );
  }
  const generalExpenses = report.financialSummary.generalExpenses ?? 0;
  if (generalExpenses > 0) {
    lines.push(
      [
        escapeCsvCell('Portfolio-wide / General'),
        0,
        0,
        '0.00',
        '0.00',
        '0.00',
        generalExpenses.toFixed(2),
        (-generalExpenses).toFixed(2),
      ].join(','),
    );
  }
  return lines.join('\n');
}

export async function fetchLandlordExpenses(filters?: {
  readonly propertyId?: string | null;
  readonly startDate?: string | null;
  readonly endDate?: string | null;
  readonly includeVoid?: boolean;
}): Promise<{ data: LandlordExpenseRow[]; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_expenses', {
      p_property_id: filters?.propertyId ?? null,
      p_start_date: filters?.startDate ?? null,
      p_end_date: filters?.endDate ?? null,
      p_include_void: filters?.includeVoid ?? false,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseLandlordExpenses(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function uploadExpenseReceipt(
  landlordId: string,
  file: File,
): Promise<{ path: string | null; error: string | null }> {
  const validationError = validateReceiptFile(file);
  if (validationError) return { path: null, error: validationError };

  const client = getSupabaseClient();
  if (!client) return { path: null, error: 'Supabase is not configured.' };

  const ext = getFileExtension(file.type);
  const uniqueName =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const path = `${landlordId}/${uniqueName}.${ext}`;

  try {
    const { error } = await client.storage
      .from(RECEIPT_BUCKET)
      .upload(path, file, {
        contentType: file.type,
        upsert: false,
      });
    if (error) return { path: null, error: toSafeErrorMessage(error) };
    return { path, error: null };
  } catch (error) {
    return { path: null, error: toSafeErrorMessage(error) };
  }
}

export async function createSignedReceiptUrl(
  receiptPath: string,
): Promise<{ url: string | null; error: string | null }> {
  if (!isValidReceiptPath(receiptPath)) {
    return { url: null, error: 'Invalid receipt storage path.' };
  }
  const client = getSupabaseClient();
  if (!client) return { url: null, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.storage
      .from(RECEIPT_BUCKET)
      .createSignedUrl(receiptPath.trim(), 300);
    if (error || !data?.signedUrl) {
      return { url: null, error: toSafeErrorMessage(error) };
    }
    return { url: data.signedUrl, error: null };
  } catch (error) {
    return { url: null, error: toSafeErrorMessage(error) };
  }
}

export async function saveLandlordExpense(
  input: ExpenseFormInput,
): Promise<{ error: string | null }> {
  const validationError = validateExpenseInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_save_expense', {
      p_id: input.id ?? null,
      p_property_id: input.propertyId || null,
      p_category: input.category.trim(),
      p_description: input.description.trim(),
      p_amount: input.amount,
      p_expense_date: input.expenseDate,
      p_receipt_path: input.receiptPath ?? null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function voidLandlordExpense(
  expenseId: string,
  reason?: string,
): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };
  try {
    const { error } = await client.rpc('landlord_void_expense', {
      p_expense_id: expenseId,
      p_reason: reason?.trim() || null,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function fetchLandlordOperationalReport(params: {
  readonly startDate: string;
  readonly endDate: string;
  readonly propertyId?: string | null;
}): Promise<{ data: OperationalReportData | null; error: string | null }> {
  if (
    !isValidIsoCalendarDate(params.startDate) ||
    !isValidIsoCalendarDate(params.endDate)
  ) {
    return { data: null, error: 'Select valid start and end dates.' };
  }
  if (params.endDate < params.startDate) {
    return { data: null, error: 'End date cannot be earlier than start date.' };
  }

  const client = getSupabaseClient();
  if (!client) return { data: null, error: 'Supabase is not configured.' };

  try {
    const { data, error } = await client.rpc(
      'landlord_get_operational_report',
      {
        p_start_date: params.startDate,
        p_end_date: params.endDate,
        p_property_id: params.propertyId || null,
      },
    );
    if (error) return { data: null, error: toSafeErrorMessage(error) };
    const parsed = parseOperationalReport(data);
    if (!parsed) {
      return { data: null, error: 'Unable to load operational report.' };
    }
    return { data: parsed, error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}
