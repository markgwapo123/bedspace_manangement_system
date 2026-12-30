import {
  CreditCard,
  Plus,
  RefreshCw,
  RotateCcw,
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
  computeAutoFifoAllocations,
  fetchLandlordBills,
  fetchLandlordPayments,
  PAYMENT_METHODS,
  recordLandlordPayment,
  reverseLandlordPayment,
} from '../../lib/billing';
import { toSafeErrorMessage } from '../../lib/errors';
import { fetchLandlordTenants } from '../../lib/tenants';
import type {
  LandlordBillRow,
  LandlordPaymentRow,
  PaymentAllocationInput,
  RecordPaymentInput,
} from '../../types/billing';
import type { PaymentMethod } from '../../types/database';
import type { LandlordTenantRow } from '../../types/tenant';

interface PaymentsPageData {
  readonly tenants: LandlordTenantRow[];
  readonly bills: LandlordBillRow[];
  readonly payments: LandlordPaymentRow[];
  readonly error: string | null;
}

interface LandlordPaymentsPageProps {
  readonly loadData?: () => Promise<PaymentsPageData>;
  readonly onRecordPayment?: (
    input: RecordPaymentInput,
  ) => Promise<{ error: string | null }>;
  readonly onReversePayment?: (
    paymentId: string,
    reason: string,
  ) => Promise<{ error: string | null }>;
}

async function defaultLoadData(): Promise<PaymentsPageData> {
  const [tenantRes, billRes, payRes] = await Promise.all([
    fetchLandlordTenants(null),
    fetchLandlordBills(),
    fetchLandlordPayments(null),
  ]);
  return {
    tenants: tenantRes.data,
    bills: billRes.data,
    payments: payRes.data,
    error: tenantRes.error || billRes.error || payRes.error,
  };
}

type PaymentTypeFilter = 'ALL' | 'PAYMENTS' | 'REVERSALS';

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer',
  GCASH: 'GCash',
  MAYA: 'Maya',
  CHECK: 'Check',
  OTHER: 'Other',
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function sumBalancesInCents(bills: readonly LandlordBillRow[]): number {
  let cents = 0;
  for (const b of bills) {
    cents += Math.round(b.balance * 100);
  }
  return cents;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function LandlordPaymentsPage({
  loadData = defaultLoadData,
  onRecordPayment = recordLandlordPayment,
  onReversePayment = reverseLandlordPayment,
}: LandlordPaymentsPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tenants, setTenants] = useState<LandlordTenantRow[]>([]);
  const [bills, setBills] = useState<LandlordBillRow[]>([]);
  const [payments, setPayments] = useState<LandlordPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<PaymentTypeFilter>('ALL');
  const [query, setQuery] = useState('');

  // Record Payment Modal
  const [recordOpen, setRecordOpen] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayIsoDate());
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [allocMode, setAllocMode] = useState<'auto' | 'manual'>('auto');
  const [manualAmounts, setManualAmounts] = useState<Record<string, string>>(
    {},
  );
  const [saving, setSaving] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);

  // Reverse Payment Modal
  const [reverseTarget, setReverseTarget] =
    useState<LandlordPaymentRow | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const lastDeepLinkRef = useRef<string | null>(null);
  const recordDialogRef = useRef<HTMLDivElement>(null);
  const reverseDialogRef = useRef<HTMLDivElement>(null);

  const closeRecordModal = useCallback(() => setRecordOpen(false), []);
  const closeReverseModal = useCallback(() => setReverseTarget(null), []);

  useModalFocus(recordOpen, recordDialogRef, closeRecordModal, !saving);
  useModalFocus(
    Boolean(reverseTarget),
    reverseDialogRef,
    closeReverseModal,
    !reversing,
  );

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      setTenants(res.tenants);
      setBills(res.bills);
      setPayments(res.payments);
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

  const openBillsByTenant = useMemo(() => {
    const map = new Map<string, LandlordBillRow[]>();
    for (const b of bills) {
      if (b.effectiveStatus === 'VOID' || b.balance <= 0) continue;
      const list = map.get(b.tenantId) ?? [];
      list.push(b);
      map.set(b.tenantId, list);
    }
    for (const [tid, list] of map.entries()) {
      list.sort((a, b) => {
        if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.billingPeriodStart !== b.billingPeriodStart) {
          return a.billingPeriodStart.localeCompare(b.billingPeriodStart);
        }
        return a.id.localeCompare(b.id);
      });
      map.set(tid, list);
    }
    return map;
  }, [bills]);

  const tenantsWithOpenBills = useMemo(
    () => tenants.filter((t) => (openBillsByTenant.get(t.id)?.length ?? 0) > 0),
    [tenants, openBillsByTenant],
  );

  // Support deep link from Billing page: /landlord/payments?tenant=...&bill=...
  const rawDeepLinkKey = `${searchParams.get('tenant') ?? ''}|${searchParams.get('bill') ?? ''}`;
  useEffect(() => {
    if (loading) return;
    const paramTenant = searchParams.get('tenant');
    const paramBill = searchParams.get('bill');
    if (!paramTenant) {
      lastDeepLinkRef.current = null;
      return;
    }
    if (lastDeepLinkRef.current === rawDeepLinkKey) return;
    lastDeepLinkRef.current = rawDeepLinkKey;

    const next = new URLSearchParams(searchParams);
    next.delete('tenant');
    next.delete('bill');
    setSearchParams(next, { replace: true });

    const tenantOpen = openBillsByTenant.get(paramTenant) ?? [];
    if (tenantOpen.length === 0) {
      setNotice('The selected tenant currently has no open unpaid balance.');
      return;
    }

    const targetBill = paramBill
      ? tenantOpen.find((b) => b.id === paramBill)
      : undefined;

    setTenantId(paramTenant);
    setPaymentDate(getTodayIsoDate());
    setMethod('CASH');
    setReferenceNumber('');
    setNotes('');
    setRecordError(null);

    if (targetBill) {
      setAmount(String(targetBill.balance));
      setAllocMode('manual');
      setManualAmounts({ [targetBill.id]: String(targetBill.balance) });
    } else {
      const total = sumBalancesInCents(tenantOpen) / 100;
      setAmount(String(total));
      setAllocMode('auto');
      setManualAmounts({});
    }
    setRecordOpen(true);
  }, [loading, rawDeepLinkKey, searchParams, setSearchParams, openBillsByTenant]);

  const selectedTenantOpenBills = useMemo(
    () => openBillsByTenant.get(tenantId) ?? [],
    [openBillsByTenant, tenantId],
  );

  const selectedTenantTotalOpen = useMemo(
    () => sumBalancesInCents(selectedTenantOpenBills) / 100,
    [selectedTenantOpenBills],
  );

  const parsedAmount = useMemo(() => {
    const val = Number(amount.trim());
    return Number.isFinite(val) ? val : 0;
  }, [amount]);

  const fifoPreview = useMemo(
    () => computeAutoFifoAllocations(selectedTenantOpenBills, parsedAmount),
    [selectedTenantOpenBills, parsedAmount],
  );

  const manualStats = useMemo(() => {
    let cents = 0;
    let hasInvalid = false;
    for (const b of selectedTenantOpenBills) {
      const raw = (manualAmounts[b.id] ?? '').trim();
      if (!raw) continue;
      const n = Number(raw);
      if (
        !Number.isFinite(n) ||
        n < 0 ||
        Number(n.toFixed(2)) !== n ||
        n > b.balance
      ) {
        hasInvalid = true;
        continue;
      }
      if (n > 0) cents += Math.round(n * 100);
    }
    return { total: cents / 100, cents, hasInvalid };
  }, [selectedTenantOpenBills, manualAmounts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments.filter((p) => {
      if (typeFilter === 'PAYMENTS' && p.isReversal) return false;
      if (typeFilter === 'REVERSALS' && !p.isReversal) return false;
      if (!q) return true;
      return (
        p.tenantName.toLowerCase().includes(q) ||
        (p.referenceNumber ?? '').toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q) ||
        METHOD_LABEL[p.method].toLowerCase().includes(q)
      );
    });
  }, [payments, typeFilter, query]);

  const openRecordModal = () => {
    const firstTenant = tenantsWithOpenBills[0];
    const open = firstTenant ? (openBillsByTenant.get(firstTenant.id) ?? []) : [];
    const total = sumBalancesInCents(open) / 100;
    setTenantId(firstTenant?.id ?? '');
    setAmount(total > 0 ? String(total) : '');
    setPaymentDate(getTodayIsoDate());
    setMethod('CASH');
    setReferenceNumber('');
    setNotes('');
    setAllocMode('auto');
    setManualAmounts({});
    setRecordError(null);
    setRecordOpen(true);
  };

  const handleSelectTenant = (nextTenantId: string) => {
    setTenantId(nextTenantId);
    const open = openBillsByTenant.get(nextTenantId) ?? [];
    const total = sumBalancesInCents(open) / 100;
    setAmount(total > 0 ? String(total) : '');
    setManualAmounts({});
  };

  const switchToManualMode = () => {
    setAllocMode('manual');
    const hasAnyManual = Object.values(manualAmounts).some(
      (v) => v.trim() !== '',
    );
    if (!hasAnyManual && fifoPreview.length > 0) {
      const seeded: Record<string, string> = {};
      for (const item of fifoPreview) {
        seeded[item.billId] = String(item.amount);
      }
      setManualAmounts(seeded);
    }
  };

  const handleRecordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRecordError(null);
    setNotice(null);

    let manualPayload: PaymentAllocationInput[] | null = null;
    if (allocMode === 'manual') {
      manualPayload = [];
      for (const b of selectedTenantOpenBills) {
        const raw = (manualAmounts[b.id] ?? '').trim();
        if (!raw) continue;
        const val = Number(raw);
        if (
          !Number.isFinite(val) ||
          val < 0 ||
          Number(val.toFixed(2)) !== val
        ) {
          setRecordError(
            'Manual bill allocations must be non-negative amounts with at most 2 decimal places.',
          );
          return;
        }
        if (val > b.balance) {
          setRecordError(
            'Manual bill allocation cannot exceed the bill balance.',
          );
          return;
        }
        if (val > 0) {
          manualPayload.push({ billId: b.id, amount: val });
        }
      }
    }

    setSaving(true);
    try {
      const res = await onRecordPayment({
        tenantId,
        amount: Number(amount.trim()),
        paymentDate,
        method,
        referenceNumber,
        notes,
        allocations: manualPayload,
      });
      if (res.error) {
        setRecordError(res.error);
        return;
      }
      setRecordOpen(false);
      setNotice('Payment recorded and allocated across bills.');
      await refresh();
    } catch (err) {
      setRecordError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReverseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setReversing(true);
    setReverseError(null);
    setNotice(null);
    try {
      const res = await onReversePayment(reverseTarget.id, reverseReason);
      if (res.error) {
        setReverseError(res.error);
        return;
      }
      setReverseTarget(null);
      setNotice(
        'Reversal recorded. Original payment remains in the immutable ledger and bill balances have been restored.',
      );
      await refresh();
    } catch (err) {
      setReverseError(toSafeErrorMessage(err));
    } finally {
      setReversing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Payments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Record payments atomically across one or multiple bills with an
            append-only reversal ledger.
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
            disabled={tenantsWithOpenBills.length === 0}
            onClick={openRecordModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Record Payment</span>
          </button>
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

      {!loading && tenantsWithOpenBills.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
          No open unpaid bills right now.{' '}
          <Link
            to="/landlord/billing"
            className="font-semibold text-teal-700 underline"
          >
            Create or generate bills
          </Link>{' '}
          before recording a payment.
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tenant, reference, method…"
            aria-label="Search payments"
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All Entries' },
              { key: 'PAYMENTS', label: 'Payments' },
              { key: 'REVERSALS', label: 'Reversals' },
            ] as const
          ).map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={typeFilter === key}
              onClick={() => setTypeFilter(key)}
              className={[
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                typeFilter === key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Payment Ledger */}
      {loading && payments.length === 0 ? (
        <p className="text-sm text-slate-500">Loading payment ledger…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CreditCard
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No payment entries found
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Recorded tenant payments and immutable reversals will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((payment) => (
            <article
              key={payment.id}
              className={[
                'rounded-2xl border bg-white p-5 shadow-xs',
                payment.isReversal
                  ? 'border-rose-200 bg-rose-50/30'
                  : 'border-slate-200',
              ].join(' ')}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      {payment.tenantName}
                    </h2>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {METHOD_LABEL[payment.method]}
                    </span>
                    {payment.isReversal && (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                        Reversal
                      </span>
                    )}
                    {!payment.isReversal && payment.isReversed && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                        Reversed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Date: {payment.paymentDate}
                    {payment.referenceNumber && (
                      <>
                        {' '}
                        · Ref:{' '}
                        <span className="font-mono text-slate-700">
                          {payment.referenceNumber}
                        </span>
                      </>
                    )}
                  </p>
                  {payment.notes && (
                    <p className="text-xs text-slate-600">{payment.notes}</p>
                  )}
                </div>

                <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                  <p
                    className={[
                      'text-lg font-bold',
                      payment.isReversal
                        ? 'text-rose-700'
                        : 'text-emerald-700',
                    ].join(' ')}
                  >
                    {formatPhp(payment.amount)}
                  </p>
                  {!payment.isReversal && !payment.isReversed && (
                    <button
                      type="button"
                      onClick={() => {
                        setReverseTarget(payment);
                        setReverseReason('');
                        setReverseError(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reverse</span>
                    </button>
                  )}
                </div>
              </div>

              {payment.allocations.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Bill Allocations
                  </p>
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {payment.allocations.map((alloc) => (
                      <li
                        key={alloc.id}
                        className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                      >
                        {alloc.billingPeriodStart}–{alloc.billingPeriodEnd}:{' '}
                        <span className="font-semibold">
                          {formatPhp(alloc.amountAllocated)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Record Payment Modal */}
      {recordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!saving) setRecordOpen(false);
            }}
          />
          <div
            ref={recordDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Record tenant payment"
            className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Record Payment
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setRecordOpen(false)}
                aria-label="Close modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {recordError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {recordError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleRecordSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="pay-tenant"
                  className="block text-sm font-medium text-slate-700"
                >
                  Tenant
                </label>
                <select
                  id="pay-tenant"
                  required
                  value={tenantId}
                  onChange={(e) => handleSelectTenant(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select tenant with open bills</option>
                  {tenantsWithOpenBills.map((t) => {
                    const open = openBillsByTenant.get(t.id) ?? [];
                    const total = sumBalancesInCents(open) / 100;
                    return (
                      <option key={t.id} value={t.id}>
                        {t.fullName} — Open Balance {formatPhp(total)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="pay-amount"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Payment Amount (PHP)
                  </label>
                  <input
                    id="pay-amount"
                    type="number"
                    min={0.01}
                    max={selectedTenantTotalOpen || 9999999999.99}
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pay-date"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Payment Date
                  </label>
                  <input
                    id="pay-date"
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pay-method"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Method
                  </label>
                  <select
                    id="pay-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pay-ref"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Reference Number{' '}
                    <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="pay-ref"
                    type="text"
                    maxLength={120}
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    placeholder="GCash ref, receipt #, etc."
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pay-notes"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Notes <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="pay-notes"
                    type="text"
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Allocation Mode */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Bill Allocation (Open: {formatPhp(selectedTenantTotalOpen)})
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      aria-pressed={allocMode === 'auto'}
                      onClick={() => setAllocMode('auto')}
                      className={[
                        'rounded-md px-2.5 py-1 text-xs font-semibold',
                        allocMode === 'auto'
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 bg-white text-slate-600',
                      ].join(' ')}
                    >
                      Auto (Oldest Due First)
                    </button>
                    <button
                      type="button"
                      aria-pressed={allocMode === 'manual'}
                      onClick={switchToManualMode}
                      className={[
                        'rounded-md px-2.5 py-1 text-xs font-semibold',
                        allocMode === 'manual'
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 bg-white text-slate-600',
                      ].join(' ')}
                    >
                      Manual Split
                    </button>
                  </div>
                </div>

                {allocMode === 'auto' ? (
                  fifoPreview.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Enter a valid payment amount to preview oldest-first bill
                      allocations.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5 text-xs">
                      {fifoPreview.map((item) => {
                        const bill = selectedTenantOpenBills.find(
                          (b) => b.id === item.billId,
                        );
                        return (
                          <li
                            key={item.billId}
                            className="flex items-center justify-between rounded-lg bg-white px-3 py-2"
                          >
                            <span className="text-slate-700">
                              Due {bill?.dueDate} ({bill?.billingPeriodStart}–
                              {bill?.billingPeriodEnd})
                            </span>
                            <span className="font-semibold text-teal-700">
                              {formatPhp(item.amount)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : (
                  <div className="mt-3 space-y-2">
                    {selectedTenantOpenBills.map((bill) => (
                      <div
                        key={bill.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800">
                            {bill.billingPeriodStart} to {bill.billingPeriodEnd}
                          </p>
                          <p className="text-slate-500">
                            Due {bill.dueDate} · Balance:{' '}
                            {formatPhp(bill.balance)}
                          </p>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={bill.balance}
                          step="0.01"
                          aria-label={`Allocation for ${bill.billingPeriodStart} to ${bill.billingPeriodEnd} (due ${bill.dueDate})`}
                          value={manualAmounts[bill.id] ?? ''}
                          onChange={(e) =>
                            setManualAmounts((prev) => ({
                              ...prev,
                              [bill.id]: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right text-xs"
                        />
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-slate-600">Allocated Total</span>
                      <div className="flex items-center gap-2">
                        {!manualStats.hasInvalid &&
                          manualStats.cents > 0 &&
                          manualStats.cents !==
                            Math.round(parsedAmount * 100) && (
                            <button
                              type="button"
                              onClick={() =>
                                setAmount(String(manualStats.total))
                              }
                              className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              Sync payment amount
                            </button>
                          )}
                        <span
                          className={[
                            'font-semibold',
                            !manualStats.hasInvalid &&
                            manualStats.cents > 0 &&
                            manualStats.cents === Math.round(parsedAmount * 100)
                              ? 'text-emerald-700'
                              : 'text-rose-700',
                          ].join(' ')}
                        >
                          {formatPhp(manualStats.total)} /{' '}
                          {formatPhp(parsedAmount)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setRecordOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {saving ? 'Recording…' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reverse Payment Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!reversing) setReverseTarget(null);
            }}
          />
          <div
            ref={reverseDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Reverse payment"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Reverse Payment
              </h2>
              <button
                type="button"
                disabled={reversing}
                onClick={() => setReverseTarget(null)}
                aria-label="Close reversal modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Creates a permanent negative reversal of{' '}
              <strong>{formatPhp(-reverseTarget.amount)}</strong> for{' '}
              <strong>{reverseTarget.tenantName}</strong> and restores allocated
              bill balances. The original entry is never deleted.
            </p>

            {reverseError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {reverseError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleReverseSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="reverse-reason"
                  className="block text-sm font-medium text-slate-700"
                >
                  Reversal Reason
                </label>
                <textarea
                  id="reverse-reason"
                  rows={2}
                  required
                  maxLength={500}
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="Duplicate payment entry, bounced check, wrong tenant, etc."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={reversing}
                  onClick={() => setReverseTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reversing}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {reversing ? 'Reversing…' : 'Confirm Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
