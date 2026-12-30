import {
  Building2,
  CalendarClock,
  DoorOpen,
  Megaphone,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchLandlordDashboardSummary,
  fetchPublishedAnnouncements,
  formatDateInTimezone,
  getSubscriptionCountdown,
} from '../../lib/landlord';
import type {
  LandlordDashboardSummary,
  PublishedAnnouncement,
} from '../../types/landlord';

interface LandlordDashboardData {
  readonly summary: LandlordDashboardSummary | null;
  readonly announcements: PublishedAnnouncement[];
  readonly error: string | null;
}

interface LandlordDashboardPageProps {
  readonly loadData?: () => Promise<LandlordDashboardData>;
}

async function defaultLoadData(): Promise<LandlordDashboardData> {
  const [summaryRes, annRes] = await Promise.all([
    fetchLandlordDashboardSummary(),
    fetchPublishedAnnouncements(),
  ]);
  return {
    summary: summaryRes.data,
    announcements: annRes.data,
    error: summaryRes.error || annRes.error,
  };
}

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function LandlordDashboardPage({
  loadData = defaultLoadData,
}: LandlordDashboardPageProps) {
  const { authContext } = useAuth();
  const [summary, setSummary] = useState<LandlordDashboardSummary | null>(null);
  const [announcements, setAnnouncements] = useState<PublishedAnnouncement[]>(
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
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      setSummary(res.summary);
      setAnnouncements(res.announcements);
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

  const landlord = authContext?.landlord;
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
            {landlord?.businessName || 'Landlord Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Portfolio occupancy, tenant billing statuses, monthly rent
            collections, and outstanding balances.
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

      {landlord &&
        landlord.subscriptionStatus === 'TRIAL' &&
        countdown &&
        !countdown.expired && (
        <div className="flex flex-col gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3.5 text-sm text-teal-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <CalendarClock
              className="mt-0.5 h-4 w-4 shrink-0 text-teal-700"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                Free Trial Active · {countdown.daysRemaining} day
                {countdown.daysRemaining === 1 ? '' : 's'} remaining
              </p>
              <p className="text-xs text-teal-800">
                Ends {formatDateInTimezone(landlord.trialEndsAt, landlord.timezone)} (
                {landlord.timezone}) · Informational countdown; server-enforced.
              </p>
            </div>
          </div>
          <Link
            to="/landlord/subscription"
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
          >
            View Subscription
          </Link>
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

      {loading && !summary ? (
        <p className="text-sm text-slate-500">Loading dashboard summary…</p>
      ) : summary ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Properties / Rooms
                </p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {summary.totalProperties} / {summary.totalRooms}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {summary.occupiedRooms} occupied · {summary.availableRooms}{' '}
                available
                {summary.maintenanceRooms > 0
                  ? ` · ${summary.maintenanceRooms} maintenance`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Active Tenants
                </p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {summary.activeTenants}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {summary.fullRooms} rooms at full capacity
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Rent Collected (Month)
                </p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {formatPhp(summary.totalRentCollected)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Net payments recorded this month
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Outstanding Balance
                </p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {formatPhp(summary.outstandingBalance)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {summary.overdueBills} overdue bill
                {summary.overdueBills === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              Billing Status Summary
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-emerald-50/70 p-4">
                <p className="text-xs font-medium text-emerald-800">Paid</p>
                <p className="mt-1 text-xl font-bold text-emerald-900">
                  {summary.paidBills}
                </p>
              </div>
              <div className="rounded-xl bg-sky-50/70 p-4">
                <p className="text-xs font-medium text-sky-800">Partial</p>
                <p className="mt-1 text-xl font-bold text-sky-900">
                  {summary.partialBills}
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4">
                <p className="text-xs font-medium text-slate-700">Unpaid</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {summary.unpaidBills}
                </p>
              </div>
              <div className="rounded-xl bg-rose-50/70 p-4">
                <p className="text-xs font-medium text-rose-800">Overdue</p>
                <p className="mt-1 text-xl font-bold text-rose-900">
                  {summary.overdueBills}
                </p>
              </div>
            </div>
          </section>
        </>
      ) : null}

      {announcements.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-teal-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Platform Announcements
            </h2>
          </div>
          <ul className="mt-4 divide-y divide-slate-100">
            {announcements.map((ann) => (
              <li key={ann.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-slate-900">
                  {ann.title}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                  {ann.body}
                </p>
                {ann.publishedAt && (
                  <p className="mt-1 text-xs text-slate-400">
                    {new Date(ann.publishedAt).toLocaleDateString()}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
