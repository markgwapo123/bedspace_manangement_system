import {
  Ban,
  CalendarPlus,
  CreditCard,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useModalFocus } from '../../hooks/useModalFocus';
import {
  createLandlordBill,
  fetchLandlordBills,
  generateMonthlyBills,
  voidLandlordBill,
} from '../../lib/billing';
import { toSafeErrorMessage } from '../../lib/errors';
import { fetchLandlordProperties } from '../../lib/properties';
import { fetchLandlordTenants } from '../../lib/tenants';
import type { BillCreateInput, LandlordBillRow } from '../../types/billing';
import type { BillStatus } from '../../types/database';
import type { PropertySummaryRow } from '../../types/property';
import type { LandlordTenantRow } from '../../types/tenant';

interface BillingPageData {
  readonly properties: PropertySummaryRow[];
  readonly tenants: LandlordTenantRow[];
  readonly bills: LandlordBillRow[];
  readonly error: string | null;
}

interface LandlordBillingPageProps {
  readonly loadData?: () => Promise<BillingPageData>;
  readonly onCreateBill?: (
    input: BillCreateInput,
  ) => Promise<{ error: string | null }>;
  readonly onGenerateMonthly?: (
    billingMonthIso: string,
    propertyId?: string | null,
  ) => Promise<{
    createdCount: number;
    skippedCount: number;
    error: string | null;
  }>;
  readonly onVoidBill?: (
    billId: string,
    reason?: string,
  ) => Promise<{ error: string | null }>;
}

async function defaultLoadData(): Promise<BillingPageData> {
  const [propRes, tenantRes, billRes] = await Promise.all([
    fetchLandlordProperties(),
    fetchLandlordTenants(null),
    fetchLandlordBills(),
  ]);
  return {
    properties: propRes.data,
    tenants: tenantRes.data,
    bills: billRes.data,
    error: propRes.error || tenantRes.error || billRes.error,
  };
}

type BillStatusFilter = 'ALL' | BillStatus;

const BILL_STATUS_BADGE: Record<
  BillStatus,
  { label: string; className: string }
> = {
  PAID: { label: 'Paid', className: 'bg-emerald-50 text-emerald-700' },
  PARTIAL: { label: 'Partial', className: 'bg-sky-50 text-sky-700' },
  UNPAID: { label: 'Unpaid', className: 'bg-slate-100 text-slate-700' },
  OVERDUE: { label: 'Overdue', className: 'bg-rose-50 text-rose-700' },
  VOID: { label: 'Void', className: 'bg-slate-100 text-slate-500 line-through' },
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function getCurrentMonthInfo(): {
  monthValue: string;
  start: string;
  end: string;
  daysInMonth: number;
} {
  const now = new Date();
  const year = now.getFullYear();
  const monthIdx = now.getMonth();
  const monthNum = String(monthIdx + 1).padStart(2, '0');
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  return {
    monthValue: `${year}-${monthNum}`,
    start: `${year}-${monthNum}-01`,
    end: `${year}-${monthNum}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

function getDaysInIsoMonth(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate.trim());
  if (!match) return 28;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 28;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function computeDueDateForTenant(
  tenant: LandlordTenantRow | undefined,
  monthStart: string,
): string {
  const prefix = monthStart.slice(0, 7);
  const daysInMonth = getDaysInIsoMonth(monthStart);
  const rawDay =
    tenant?.rentDueDay ??
    (tenant?.moveInDate ? Number(tenant.moveInDate.slice(8, 10)) : 5);
  const clamped = Math.min(
    daysInMonth,
    Math.max(1, Number.isFinite(rawDay) ? rawDay : 5),
  );
  return `${prefix}-${String(clamped).padStart(2, '0')}`;
}

export function LandlordBillingPage({
  loadData = defaultLoadData,
  onCreateBill = createLandlordBill,
  onGenerateMonthly = generateMonthlyBills,
  onVoidBill = voidLandlordBill,
}: LandlordBillingPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [properties, setProperties] = useState<PropertySummaryRow[]>([]);
  const [tenants, setTenants] = useState<LandlordTenantRow[]>([]);
  const [bills, setBills] = useState<LandlordBillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<BillStatusFilter>('ALL');
  const [query, setQuery] = useState('');

  const rawPropertyParam = searchParams.get('property');
  const propertyFilter = useMemo(() => {
    if (!rawPropertyParam) return 'ALL';
    if (
      properties.length > 0 &&
      !properties.some((p) => p.id === rawPropertyParam)
    ) {
      return 'ALL';
    }
    return rawPropertyParam;
  }, [rawPropertyParam, properties]);

  // Create Bill Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [baseRent, setBaseRent] = useState('0');
  const [adjustments, setAdjustments] = useState('0');
  const [notes, setNotes] = useState('');
  const [savingBill, setSavingBill] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Batch Monthly Modal
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchMonth, setBatchMonth] = useState(
    () => getCurrentMonthInfo().monthValue,
  );
  const [batchPropertyId, setBatchPropertyId] = useState('ALL');
  const [generating, setGenerating] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  // Void Modal
  const [voidTarget, setVoidTarget] = useState<LandlordBillRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const createDialogRef = useRef<HTMLDivElement>(null);
  const batchDialogRef = useRef<HTMLDivElement>(null);
  const voidDialogRef = useRef<HTMLDivElement>(null);

  const closeCreateModal = useCallback(() => setCreateOpen(false), []);
  const closeBatchModal = useCallback(() => setBatchOpen(false), []);
  const closeVoidModal = useCallback(() => setVoidTarget(null), []);

  useModalFocus(createOpen, createDialogRef, closeCreateModal, !savingBill);
  useModalFocus(batchOpen, batchDialogRef, closeBatchModal, !generating);
  useModalFocus(Boolean(voidTarget), voidDialogRef, closeVoidModal, !voiding);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      setProperties(res.properties);
      setTenants(res.tenants);
      setBills(res.bills);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadData]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const activeTenants = useMemo(
    () => tenants.filter((t) => t.status === 'ACTIVE' && Boolean(t.roomId)),
    [tenants],
  );

  const activeProperties = useMemo(
    () => properties.filter((p) => p.isActive),
    [properties],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bills.filter((b) => {
      if (propertyFilter !== 'ALL' && b.propertyId !== propertyFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && b.effectiveStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.tenantName.toLowerCase().includes(q) ||
        b.propertyName.toLowerCase().includes(q) ||
        b.roomNumber.toLowerCase().includes(q) ||
        b.billingPeriodStart.includes(q)
      );
    });
  }, [bills, propertyFilter, statusFilter, query]);

  const summary = useMemo(() => {
    let billedCents = 0;
    let collectedCents = 0;
    let outstandingCents = 0;
    let overdueCount = 0;
    for (const b of bills) {
      if (b.effectiveStatus === 'VOID') continue;
      if (propertyFilter !== 'ALL' && b.propertyId !== propertyFilter) continue;
      billedCents += Math.round(b.amountDue * 100);
      collectedCents += Math.round(b.amountPaid * 100);
      outstandingCents += Math.round(b.balance * 100);
      if (b.effectiveStatus === 'OVERDUE') overdueCount += 1;
    }
    return {
      billed: billedCents / 100,
      collected: collectedCents / 100,
      outstanding: outstandingCents / 100,
      overdueCount,
    };
  }, [bills, propertyFilter]);

  const handlePropertyFilterChange = (next: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'ALL') nextParams.delete('property');
    else nextParams.set('property', next);
    setSearchParams(nextParams, { replace: true });
  };

  const openCreateModal = () => {
    const month = getCurrentMonthInfo();
    const defaultTenant =
      (propertyFilter !== 'ALL'
        ? activeTenants.find((t) => t.propertyId === propertyFilter)
        : undefined) ?? activeTenants[0];
    setTenantId(defaultTenant?.id ?? '');
    setPeriodStart(month.start);
    setPeriodEnd(month.end);
    setDueDate(computeDueDateForTenant(defaultTenant, month.start));
    setBaseRent(defaultTenant ? String(defaultTenant.monthlyRent) : '0');
    setAdjustments('0');
    setNotes('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleSelectTenant = (nextTenantId: string) => {
    setTenantId(nextTenantId);
    const tenant = activeTenants.find((t) => t.id === nextTenantId);
    if (tenant) {
      setBaseRent(String(tenant.monthlyRent));
      const month = getCurrentMonthInfo();
      setDueDate(computeDueDateForTenant(tenant, periodStart || month.start));
    }
  };

  const computedTotal = useMemo(() => {
    const base = Number(baseRent.trim() === '' ? '0' : baseRent.trim());
    const adj = Number(adjustments.trim() === '' ? '0' : adjustments.trim());
    if (!Number.isFinite(base) || !Number.isFinite(adj)) return 0;
    return Number((base + adj).toFixed(2));
  }, [baseRent, adjustments]);

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingBill(true);
    setCreateError(null);
    setNotice(null);
    try {
      const res = await onCreateBill({
        tenantId,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        dueDate,
        baseRent: Number(baseRent.trim() === '' ? '0' : baseRent.trim()),
        adjustments: Number(
          adjustments.trim() === '' ? '0' : adjustments.trim(),
        ),
        notes,
      });
      if (res.error) {
        setCreateError(res.error);
        return;
      }
      setCreateOpen(false);
      setNotice('Rental bill created.');
      await refresh();
    } catch (err) {
      setCreateError(toSafeErrorMessage(err));
    } finally {
      setSavingBill(false);
    }
  };

  const handleBatchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}$/.test(batchMonth)) {
      setBatchError('Select a valid billing month.');
      return;
    }
    setGenerating(true);
    setBatchError(null);
    setNotice(null);
    try {
      const res = await onGenerateMonthly(
        `${batchMonth}-01`,
        batchPropertyId === 'ALL' ? null : batchPropertyId,
      );
      if (res.error) {
        setBatchError(res.error);
        return;
      }
      setBatchOpen(false);
      setNotice(
        `Monthly billing complete: ${res.createdCount} bill(s) created, ${res.skippedCount} already billed and skipped.`,
      );
      await refresh();
    } catch (err) {
      setBatchError(toSafeErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleVoidSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setVoiding(true);
    setVoidError(null);
    setNotice(null);
    try {
      const res = await onVoidBill(voidTarget.id, voidReason);
      if (res.error) {
        setVoidError(res.error);
        return;
      }
      setVoidTarget(null);
      setNotice('Bill marked as void. Financial record preserved.');
      await refresh();
    } catch (err) {
      setVoidError(toSafeErrorMessage(err));
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Rent & Billing
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate monthly rent bills, apply adjustments, and track
            timezone-aware overdue balances.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={['h-4 w-4', loading ? 'animate-spin' : ''].join(' ')}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={activeTenants.length === 0}
            onClick={() => {
              setBatchPropertyId(
                activeProperties.some((p) => p.id === propertyFilter)
                  ? propertyFilter
                  : 'ALL',
              );
              setBatchError(null);
              setBatchOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60"
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
            <span>Generate Monthly</span>
          </button>
          <button
            type="button"
            disabled={activeTenants.length === 0}
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create Bill</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Billed</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatPhp(summary.billed)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Collected</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {formatPhp(summary.collected)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Outstanding Balance
          </p>
          <p className="mt-1 text-lg font-bold text-rose-700">
            {formatPhp(summary.outstanding)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Overdue Bills</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {summary.overdueCount}
          </p>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {!loading && activeTenants.length === 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          Bills can be created once you have at least one active tenant assigned
          to a room.{' '}
          <Link to="/landlord/tenants" className="font-semibold underline">
            Manage Tenants
          </Link>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tenant, room, or period…"
              aria-label="Search bills"
              className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <label className="sr-only" htmlFor="bill-prop-filter">
            Filter by property
          </label>
          <select
            id="bill-prop-filter"
            value={propertyFilter}
            onChange={(e) => handlePropertyFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="ALL">All Properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'OVERDUE', label: 'Overdue' },
              { key: 'UNPAID', label: 'Unpaid' },
              { key: 'PARTIAL', label: 'Partial' },
              { key: 'PAID', label: 'Paid' },
              { key: 'VOID', label: 'Void' },
            ] as const
          ).map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={statusFilter === key}
              onClick={() => setStatusFilter(key)}
              className={[
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                statusFilter === key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Bills List */}
      {loading && bills.length === 0 ? (
        <p className="text-sm text-slate-500">Loading bills…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <ReceiptText
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No bills match this filter
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Generate monthly bills for active tenants or create an itemized bill
            manually.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((bill) => {
            const badge = BILL_STATUS_BADGE[bill.effectiveStatus];
            const canRecordPayment =
              bill.effectiveStatus !== 'VOID' && bill.balance > 0;
            const canVoid =
              bill.effectiveStatus !== 'VOID' && bill.amountPaid === 0;

            return (
              <article
                key={bill.id}
                className={[
                  'flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs',
                  bill.effectiveStatus === 'VOID'
                    ? 'border-slate-200/70 opacity-75'
                    : 'border-slate-200',
                ].join(' ')}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {bill.tenantName}
                      </h2>
                      <p className="truncate text-xs text-slate-500">
                        {bill.propertyName} · Room {bill.roomNumber} · Period{' '}
                        {bill.billingPeriodStart} to {bill.billingPeriodEnd}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          badge.className,
                        ].join(' ')}
                      >
                        {badge.label}
                      </span>
                      {bill.daysOverdue > 0 && (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          {bill.daysOverdue}{' '}
                          {bill.daysOverdue === 1 ? 'day' : 'days'} overdue
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-slate-500">Due Date</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {bill.dueDate}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Amount Due</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {formatPhp(bill.amountDue)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Paid</dt>
                      <dd className="mt-0.5 font-semibold text-emerald-700">
                        {formatPhp(bill.amountPaid)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Balance</dt>
                      <dd
                        className={[
                          'mt-0.5 font-semibold',
                          bill.effectiveStatus === 'VOID'
                            ? 'text-slate-400'
                            : bill.balance > 0
                              ? 'text-rose-700'
                              : 'text-slate-700',
                        ].join(' ')}
                      >
                        {bill.effectiveStatus === 'VOID'
                          ? '—'
                          : formatPhp(bill.balance)}
                      </dd>
                    </div>
                  </dl>

                  {(bill.adjustments !== 0 || bill.notes) && (
                    <p className="text-xs text-slate-600">
                      {bill.baseRent !== null && bill.adjustments !== 0 && (
                        <span>
                          Base {formatPhp(bill.baseRent)}{' '}
                          {bill.adjustments > 0 ? '+' : ''}
                          {formatPhp(bill.adjustments)} adjustment.{' '}
                        </span>
                      )}
                      {bill.notes}
                    </p>
                  )}
                </div>

                {(canRecordPayment || canVoid) && (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    {canVoid && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidTarget(bill);
                          setVoidReason('');
                          setVoidError(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Void Bill</span>
                      </button>
                    )}
                    {canRecordPayment && (
                      <Link
                        to={`/landlord/payments?tenant=${encodeURIComponent(bill.tenantId)}&bill=${encodeURIComponent(bill.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        <CreditCard
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>Record Payment</span>
                      </Link>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create Bill Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!savingBill) setCreateOpen(false);
            }}
          />
          <div
            ref={createDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Create rental bill"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">Create Bill</h2>
              <button
                type="button"
                disabled={savingBill}
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {createError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {createError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="bill-tenant"
                  className="block text-sm font-medium text-slate-700"
                >
                  Active Tenant
                </label>
                <select
                  id="bill-tenant"
                  required
                  value={tenantId}
                  onChange={(e) => handleSelectTenant(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select tenant</option>
                  {activeTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} — {t.propertyName} Room {t.roomNumber} (
                      {formatPhp(t.monthlyRent)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="bill-period-start"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Period Start
                  </label>
                  <input
                    id="bill-period-start"
                    type="date"
                    required
                    value={periodStart}
                    onChange={(e) => setPeriodStart(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bill-period-end"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Period End
                  </label>
                  <input
                    id="bill-period-end"
                    type="date"
                    required
                    min={periodStart}
                    value={periodEnd}
                    onChange={(e) => setPeriodEnd(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bill-due-date"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Due Date
                  </label>
                  <input
                    id="bill-due-date"
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="bill-base-rent"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Base Rent (PHP)
                  </label>
                  <input
                    id="bill-base-rent"
                    type="number"
                    min={0}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={baseRent}
                    onChange={(e) => setBaseRent(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bill-adjustments"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Adjustments (PHP)
                  </label>
                  <input
                    id="bill-adjustments"
                    type="number"
                    min={-9999999999.99}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={adjustments}
                    onChange={(e) => setAdjustments(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm">
                <span className="font-medium text-slate-600">
                  Total Amount Due
                </span>
                <span className="text-base font-bold text-teal-700">
                  {formatPhp(computedTotal)}
                </span>
              </div>

              <div>
                <label
                  htmlFor="bill-notes"
                  className="block text-sm font-medium text-slate-700"
                >
                  Notes <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="bill-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Electricity/water share, discount note, etc."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingBill}
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBill}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {savingBill ? 'Saving…' : 'Save Bill'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Generate Monthly Bills Modal */}
      {batchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!generating) setBatchOpen(false);
            }}
          />
          <div
            ref={batchDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Generate monthly bills"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Generate Monthly Bills
              </h2>
              <button
                type="button"
                disabled={generating}
                onClick={() => setBatchOpen(false)}
                aria-label="Close batch modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Creates one rent bill per active tenant for the selected calendar
              month using each tenant&apos;s monthly rent and due day. Existing
              bills for that month are skipped automatically.
            </p>

            {batchError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {batchError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleBatchSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="batch-month"
                  className="block text-sm font-medium text-slate-700"
                >
                  Billing Month
                </label>
                <input
                  id="batch-month"
                  type="month"
                  required
                  value={batchMonth}
                  onChange={(e) => setBatchMonth(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="batch-property"
                  className="block text-sm font-medium text-slate-700"
                >
                  Property Scope
                </label>
                <select
                  id="batch-property"
                  value={batchPropertyId}
                  onChange={(e) => setBatchPropertyId(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="ALL">All Active Properties</option>
                  {activeProperties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => setBatchOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {generating ? 'Generating…' : 'Generate Bills'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Void Bill Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!voiding) setVoidTarget(null);
            }}
          />
          <div
            ref={voidDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Void bill"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">Void Bill</h2>
              <button
                type="button"
                disabled={voiding}
                onClick={() => setVoidTarget(null)}
                aria-label="Close void modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Voiding the bill for <strong>{voidTarget.tenantName}</strong> (
              {formatPhp(voidTarget.amountDue)}) keeps the audit trail intact
              and allows issuing a corrected bill for the same period.
            </p>

            {voidError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {voidError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleVoidSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="void-reason"
                  className="block text-sm font-medium text-slate-700"
                >
                  Reason <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="void-reason"
                  rows={2}
                  maxLength={500}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Wrong amount or billing period"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={voiding}
                  onClick={() => setVoidTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voiding}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {voiding ? 'Voiding…' : 'Confirm Void'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
