import { CalendarClock, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchOwnSubscriptionAndTransactions,
  formatDateInTimezone,
  getSubscriptionCountdown,
} from '../../lib/landlord';
import type {
  LandlordSubscriptionDetails,
  LandlordTransactionRecord,
} from '../../types/landlord';

interface SubscriptionPageData {
  readonly subscription: LandlordSubscriptionDetails | null;
  readonly transactions: LandlordTransactionRecord[];
  readonly error: string | null;
}

interface LandlordSubscriptionPageProps {
  readonly loadData?: () => Promise<SubscriptionPageData>;
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function LandlordSubscriptionPage({
  loadData = fetchOwnSubscriptionAndTransactions,
}: LandlordSubscriptionPageProps) {
  const { authContext, refreshAuthContext } = useAuth();
  const [subscription, setSubscription] =
    useState<LandlordSubscriptionDetails | null>(null);
  const [transactions, setTransactions] = useState<LandlordTransactionRecord[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const [res] = await Promise.all([loadData(), refreshAuthContext()]);
      if (reqIdRef.current !== id) return;
      setSubscription(res.subscription);
      setTransactions(res.transactions);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadData, refreshAuthContext]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const landlord = authContext?.landlord;
  const tz = landlord?.timezone;
  const isActive = Boolean(landlord?.subscriptionActive);
  const rawStatus = subscription?.status ?? landlord?.subscriptionStatus ?? 'EXPIRED';
  const displayStatus =
    rawStatus === 'DISABLED'
      ? 'DISABLED'
      : !isActive
        ? 'EXPIRED'
        : rawStatus;
  const countdown = landlord
    ? getSubscriptionCountdown({
        status: landlord.subscriptionStatus,
        active: landlord.subscriptionActive,
        trialEndsAt: landlord.trialEndsAt,
        currentPeriodEndsAt: landlord.currentPeriodEndsAt,
      })
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Subscription &amp; Trial
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitor your free trial or active plan status and review recorded
            subscription transactions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw
            className={['h-4 w-4', loading ? 'animate-spin' : ''].join(' ')}
            aria-hidden="true"
          />
          <span>Refresh Status</span>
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

      {!isActive && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900"
        >
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-rose-600"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-semibold">
              Management Access Temporarily Disabled
            </p>
            <p>
              Please contact the BoardMate administrator to activate or
              reactivate your subscription. None of your properties, rooms,
              tenants, bills, payments, or expenses have been deleted — once
              reactivated, click <strong>Refresh Status</strong> above to resume
              full access immediately.
            </p>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        {loading && !subscription ? (
          <p className="text-sm text-slate-500">Loading subscription details…</p>
        ) : !subscription ? (
          <p className="text-sm text-slate-600">
            Subscription record unavailable. Click <strong>Refresh Status</strong>{' '}
            or contact the BoardMate administrator.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className={[
                    'flex h-10 w-10 items-center justify-center rounded-xl',
                    isActive
                      ? 'bg-teal-50 text-teal-700'
                      : 'bg-rose-50 text-rose-600',
                  ].join(' ')}
                >
                  {isActive ? (
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <CalendarClock className="h-5 w-5" aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Plan: {subscription.planName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Status: {displayStatus}
                    {countdown && !countdown.expired && countdown.targetDate
                      ? ` · ${countdown.daysRemaining} day${countdown.daysRemaining === 1 ? '' : 's'} remaining (informational)`
                      : ''}
                  </p>
                </div>
              </div>
              <span
                className={[
                  'rounded-full px-3 py-1 text-xs font-semibold',
                  isActive
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700',
                ].join(' ')}
              >
                {isActive ? 'Active Access' : 'Access Disabled'}
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Trial Started
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {formatDateInTimezone(subscription.trialStartsAt, tz)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Trial Ends
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {formatDateInTimezone(subscription.trialEndsAt, tz)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Paid Period Start
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {subscription.currentPeriodStartsAt
                    ? formatDateInTimezone(subscription.currentPeriodStartsAt, tz)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Paid Period End
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {subscription.currentPeriodEndsAt
                    ? formatDateInTimezone(subscription.currentPeriodEndsAt, tz)
                    : '—'}
                </dd>
              </div>
            </dl>

            <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
              In BoardMate v1, paid subscriptions are manually activated and
              renewed by the BoardMate administrator (no automatic card billing).
              Access rules are always enforced on the server.
            </p>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">
          Subscription Transaction History
        </h2>
        {transactions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No subscription transactions recorded yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">Amount</th>
                  <th className="px-4 py-2.5 font-semibold">Reference</th>
                  <th className="px-4 py-2.5 font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
                        {tx.transactionType}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-900">
                      {formatCurrency(tx.amount, tx.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {tx.referenceNumber || '—'}
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-slate-600">
                      {tx.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
