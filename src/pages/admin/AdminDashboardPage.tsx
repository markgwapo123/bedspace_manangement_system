import {
  Activity,
  Building2,
  DoorOpen,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminAuditLogs, fetchPlatformSummary } from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import type { AdminAuditLogRow, PlatformSummary } from '../../types/admin';

interface AdminDashboardData {
  readonly summary: PlatformSummary | null;
  readonly recentLogs: AdminAuditLogRow[];
  readonly error: string | null;
}

interface AdminDashboardPageProps {
  readonly loadData?: () => Promise<AdminDashboardData>;
}

async function defaultLoadData(): Promise<AdminDashboardData> {
  const [summaryRes, logsRes] = await Promise.all([
    fetchPlatformSummary(),
    fetchAdminAuditLogs(8),
  ]);
  return {
    summary: summaryRes.data,
    recentLogs: logsRes.data,
    error: summaryRes.error || logsRes.error,
  };
}

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function AdminDashboardPage({
  loadData = defaultLoadData,
}: AdminDashboardPageProps) {
  const [summary, setSummary] = useState<PlatformSummary | null>(null);
  const [recentLogs, setRecentLogs] = useState<AdminAuditLogRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loadData();
      if (reqIdRef.current !== id) return;
      setSummary(result.summary);
      setRecentLogs(result.recentLogs);
      setError(result.error);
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

  const kpis = summary
    ? [
        {
          label: 'Total Landlords',
          value: String(summary.totalLandlords),
          sub: `${summary.trialSubscriptions} trial · ${summary.activeSubscriptions} paid`,
          icon: Users,
        },
        {
          label: 'Expired / Disabled',
          value: String(summary.expiredOrDisabledSubscriptions),
          sub: 'Subscriptions requiring attention',
          icon: ShieldCheck,
        },
        {
          label: 'Properties & Rooms',
          value: `${summary.totalProperties} / ${summary.totalRooms}`,
          sub: 'Boarding houses / total rooms',
          icon: Building2,
        },
        {
          label: 'Active Tenants',
          value: String(summary.activeTenants),
          sub: 'Currently occupying rooms',
          icon: DoorOpen,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Platform Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live overview of BoardMate landlords, subscriptions, occupancy, and
            audit activity.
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
        <p className="text-sm text-slate-500">Loading platform metrics…</p>
      ) : summary ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map(({ label, value, sub, icon: Icon }) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {label}
                  </p>
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
                <p className="mt-1 text-xs text-slate-500">{sub}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Wallet className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Recorded Subscription Revenue
                  </p>
                  <p className="text-xl font-bold text-slate-900">
                    {formatPhp(summary.totalRevenue)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/admin/subscriptions"
                  className="rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  Manage Subscriptions
                </Link>
                <Link
                  to="/admin/announcements"
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Announcements
                </Link>
              </div>
            </div>
          </div>
        </>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Recent Audit Activity
            </h2>
          </div>
          <Link
            to="/admin/audit-logs"
            className="text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            View all
          </Link>
        </div>

        {recentLogs.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            No audit activity recorded yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {recentLogs.map((log) => (
              <li
                key={log.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {log.action}
                  </p>
                  <p className="text-xs text-slate-500">
                    {log.entityType} · {log.actorRole ?? 'SYSTEM'}
                  </p>
                </div>
                <time className="shrink-0 text-xs text-slate-500">
                  {new Date(log.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
