import { CreditCard, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toSafeErrorMessage } from '../../lib/errors';
import { fetchTenantPayments } from '../../lib/tenantPortal';
import type { PaymentMethod } from '../../types/database';
import type { TenantPaymentRow } from '../../types/tenantPortal';

interface TenantPaymentsPageProps {
  readonly loadPayments?: () => Promise<{
    data: TenantPaymentRow[];
    error: string | null;
  }>;
}

type TypeFilter = 'ALL' | 'PAYMENTS' | 'REVERSALS';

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

export function TenantPaymentsPage({
  loadPayments = fetchTenantPayments,
}: TenantPaymentsPageProps) {
  const [payments, setPayments] = useState<TenantPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [query, setQuery] = useState('');
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadPayments();
      if (reqIdRef.current !== id) return;
      if (!res.error) setPayments(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadPayments]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments.filter((p) => {
      if (typeFilter === 'PAYMENTS' && p.isReversal) return false;
      if (typeFilter === 'REVERSALS' && !p.isReversal) return false;
      if (!q) return true;
      return (
        (p.referenceNumber ?? '').toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q) ||
        METHOD_LABEL[p.method].toLowerCase().includes(q) ||
        p.paymentDate.includes(q)
      );
    });
  }, [payments, typeFilter, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Payment History
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Official append-only record of your rent payments and bill
            allocations.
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

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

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
            placeholder="Search reference, method, date…"
            aria-label="Search payment history"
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

      {loading && payments.length === 0 ? (
        <p className="text-sm text-slate-500">Loading payment history…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CreditCard
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {payments.length === 0
              ? 'No payment records found'
              : 'No payment records match your search'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {payments.length === 0
              ? 'Payments recorded by your landlord will appear here automatically.'
              : 'Try adjusting your search or entry filter above.'}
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
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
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
                    {payment.propertyName ? ` · ${payment.propertyName}` : ''}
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

                <p
                  className={[
                    'text-lg font-bold',
                    payment.isReversal ? 'text-rose-700' : 'text-emerald-700',
                  ].join(' ')}
                >
                  {formatPhp(payment.amount)}
                </p>
              </div>

              {payment.allocations.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Applied to Bills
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
    </div>
  );
}
