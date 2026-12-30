import { ReceiptText, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toSafeErrorMessage } from '../../lib/errors';
import { fetchTenantBills } from '../../lib/tenantPortal';
import type { BillStatus } from '../../types/database';
import type { TenantBillRow } from '../../types/tenantPortal';

interface TenantRentPageProps {
  readonly loadBills?: () => Promise<{
    data: TenantBillRow[];
    error: string | null;
  }>;
}

type BillFilter = 'ALL' | BillStatus;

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

export function TenantRentPage({
  loadBills = fetchTenantBills,
}: TenantRentPageProps) {
  const [bills, setBills] = useState<TenantBillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<BillFilter>('ALL');
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadBills();
      if (reqIdRef.current !== id) return;
      if (!res.error) setBills(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadBills]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const summary = useMemo(() => {
    let billedCents = 0;
    let paidCents = 0;
    let balanceCents = 0;
    for (const b of bills) {
      if (b.effectiveStatus === 'VOID') continue;
      billedCents += Math.round(b.amountDue * 100);
      paidCents += Math.round(b.amountPaid * 100);
      balanceCents += Math.round(b.balance * 100);
    }
    return {
      billed: billedCents / 100,
      paid: paidCents / 100,
      balance: balanceCents / 100,
    };
  }, [bills]);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return bills;
    return bills.filter((b) => b.effectiveStatus === statusFilter);
  }, [bills, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Rent
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Current and historical monthly rent bills, due dates, and remaining
            balances.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw
            className={['h-4 w-4', loading ? 'animate-spin' : ''].join(' ')}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Billed</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatPhp(summary.billed)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Paid</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {formatPhp(summary.paid)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Remaining Balance
          </p>
          <p
            className={[
              'mt-1 text-lg font-bold',
              summary.balance > 0 ? 'text-rose-700' : 'text-slate-900',
            ].join(' ')}
          >
            {formatPhp(summary.balance)}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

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

      {loading && bills.length === 0 ? (
        <p className="text-sm text-slate-500">Loading your rent bills…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <ReceiptText
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {bills.length === 0
              ? 'No rent bills found'
              : 'No rent bills match this filter'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {bills.length === 0
              ? 'Monthly rent bills issued by your landlord will appear here.'
              : 'Try selecting a different status filter above.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((bill) => {
            const badge = BILL_STATUS_BADGE[bill.effectiveStatus];
            return (
              <article
                key={bill.id}
                className={[
                  'rounded-2xl border bg-white p-5 shadow-xs',
                  bill.effectiveStatus === 'VOID'
                    ? 'border-slate-200/70 opacity-75'
                    : 'border-slate-200',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {bill.billingPeriodStart} to {bill.billingPeriodEnd}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {bill.propertyName} · Room {bill.roomNumber}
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

                <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4">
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

                {((bill.baseRent !== null && bill.adjustments !== 0) ||
                  bill.notes) && (
                  <p className="mt-3 text-xs text-slate-600">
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
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
