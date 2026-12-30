import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchPlatformSummary } from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import type { PlatformSummary } from '../../types/admin';

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function AdminReportsPage() {
  const [summary, setSummary] = useState<PlatformSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const sumRes = await fetchPlatformSummary();
      if (reqIdRef.current !== id) return;
      setSummary(sumRes.data);
      setError(sumRes.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Platform Reports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            All-time subscription distribution, portfolio utilization, and
            platform revenue breakdown.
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

      {loading && !summary ? (
        <p className="text-sm text-slate-500">Generating report…</p>
      ) : summary ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              Subscription Health
            </h2>
            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Total Registered Landlords</dt>
                <dd className="font-semibold text-slate-900">
                  {summary.totalLandlords}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Active Free Trials</dt>
                <dd className="font-semibold text-sky-700">
                  {summary.trialSubscriptions}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Active Paid Subscriptions</dt>
                <dd className="font-semibold text-emerald-700">
                  {summary.activeSubscriptions}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Expired / Disabled</dt>
                <dd className="font-semibold text-rose-700">
                  {summary.expiredOrDisabledSubscriptions}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              All-Time Transactions by Type
            </h2>
            {summary.transactionsByType.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                No transactions recorded yet.
              </p>
            ) : (
              <dl className="mt-4 divide-y divide-slate-100 text-sm">
                {summary.transactionsByType.map((entry) => (
                  <div key={entry.type} className="flex justify-between py-2.5">
                    <dt className="text-slate-600">
                      {entry.type} ({entry.count})
                    </dt>
                    <dd className="font-semibold text-slate-900">
                      {formatPhp(entry.amount)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
