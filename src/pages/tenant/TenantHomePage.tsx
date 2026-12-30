import {
  Bell,
  Building2,
  CreditCard,
  FileText,
  Megaphone,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchPublishedAnnouncements,
  formatDateInTimezone,
} from '../../lib/landlord';
import { fetchTenantOverview } from '../../lib/tenantPortal';
import type { BillStatus } from '../../types/database';
import type { PublishedAnnouncement } from '../../types/landlord';
import type { TenantOverviewData } from '../../types/tenantPortal';

interface TenantHomeData {
  readonly overview: TenantOverviewData | null;
  readonly announcements: PublishedAnnouncement[];
  readonly error: string | null;
  readonly announcementsError?: string | null;
}

interface TenantHomePageProps {
  readonly loadData?: () => Promise<TenantHomeData>;
}

async function defaultLoadData(): Promise<TenantHomeData> {
  const [ovRes, annRes] = await Promise.all([
    fetchTenantOverview(),
    fetchPublishedAnnouncements(),
  ]);
  return {
    overview: ovRes.data,
    announcements: annRes.data,
    error: ovRes.error,
    announcementsError: annRes.error,
  };
}

const BILL_BADGE: Record<BillStatus, { label: string; className: string }> = {
  PAID: { label: 'Paid', className: 'bg-emerald-50 text-emerald-700' },
  PARTIAL: { label: 'Partial', className: 'bg-sky-50 text-sky-700' },
  UNPAID: { label: 'Unpaid', className: 'bg-slate-100 text-slate-700' },
  OVERDUE: { label: 'Overdue', className: 'bg-rose-50 text-rose-700' },
  VOID: { label: 'Void', className: 'bg-slate-100 text-slate-500' },
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function TenantHomePage({
  loadData = defaultLoadData,
}: TenantHomePageProps) {
  const [overview, setOverview] = useState<TenantOverviewData | null>(null);
  const [announcements, setAnnouncements] = useState<PublishedAnnouncement[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(
    null,
  );
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    setAnnouncementsError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      if (res.overview) setOverview(res.overview);
      if (!res.announcementsError) setAnnouncements(res.announcements);
      setError(res.error);
      setAnnouncementsError(res.announcementsError ?? null);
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

  const tenancy = overview?.activeTenancy ?? null;
  const tz = tenancy?.property.timezone ?? 'Asia/Manila';
  const nextBill = overview?.nextDueBill ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {overview
              ? `Welcome, ${overview.profile.fullName}`
              : 'Tenant Home'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Your assigned room, current rent balance, and recent alerts at a
            glance.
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

      {loading && !overview ? (
        <p className="text-sm text-slate-500">Loading your portal…</p>
      ) : overview ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Monthly Rent</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {tenancy ? formatPhp(tenancy.monthlyRent) : '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Outstanding Balance
              </p>
              <p
                className={[
                  'mt-1 text-lg font-bold',
                  overview.summary.outstandingBalance > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700',
                ].join(' ')}
              >
                {formatPhp(overview.summary.outstandingBalance)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Open Bills</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {overview.summary.openBills}
                {overview.summary.overdueBills > 0 && (
                  <span className="ml-1.5 text-xs font-semibold text-rose-700">
                    ({overview.summary.overdueBills} overdue)
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Unread Alerts
              </p>
              <p className="mt-1 text-lg font-bold text-teal-700">
                {overview.summary.unreadNotifications}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Assigned Boarding House Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2
                    className="h-5 w-5 text-teal-600"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-slate-900">
                    My Boarding House
                  </h2>
                </div>
                <Link
                  to="/tenant/boarding-house"
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  View details
                </Link>
              </div>

              {tenancy ? (
                <div className="mt-4 space-y-2 text-sm">
                  <p className="text-base font-bold text-slate-900">
                    {tenancy.property.name}
                  </p>
                  <p className="text-slate-600">{tenancy.property.address}</p>
                  {tenancy.room && (
                    <p className="font-medium text-teal-700">
                      Room {tenancy.room.roomNumber} · {tenancy.room.roomType}
                    </p>
                  )}
                  <p className="text-xs text-slate-500">
                    Move-in: {tenancy.moveInDate}
                    {tenancy.rentDueDay !== null
                      ? ` · Rent due every day ${tenancy.rentDueDay}`
                      : ''}
                  </p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-slate-600">
                  No active room assignment. Your historical rent bills and
                  payment records remain available below.
                </p>
              )}
            </section>

            {/* Next Due Bill Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText
                    className="h-5 w-5 text-teal-600"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-slate-900">
                    Next Due Bill
                  </h2>
                </div>
                <div className="flex gap-3">
                  <Link
                    to="/tenant/rent"
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                  >
                    All bills
                  </Link>
                  <Link
                    to="/tenant/payments"
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    Payments
                  </Link>
                </div>
              </div>

              {nextBill ? (
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {nextBill.billingPeriodStart} to{' '}
                        {nextBill.billingPeriodEnd}
                      </p>
                      <p className="text-xs text-slate-500">
                        {nextBill.propertyName} · Room {nextBill.roomNumber}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          BILL_BADGE[nextBill.effectiveStatus].className,
                        ].join(' ')}
                      >
                        {BILL_BADGE[nextBill.effectiveStatus].label}
                      </span>
                      {nextBill.daysOverdue > 0 && (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          {nextBill.daysOverdue}{' '}
                          {nextBill.daysOverdue === 1 ? 'day' : 'days'} overdue
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
                    <div>
                      <dt className="text-slate-500">Due Date</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {nextBill.dueDate}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Amount Due</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {formatPhp(nextBill.amountDue)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Remaining</dt>
                      <dd className="mt-0.5 font-semibold text-rose-700">
                        {formatPhp(nextBill.balance)}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="mt-4 flex items-center gap-2 text-sm text-emerald-700">
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  <span>You have no unpaid rent bills right now.</span>
                </div>
              )}
            </section>
          </div>

          {/* Recent Alerts */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-teal-600" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Recent Alerts
                </h2>
              </div>
              <Link
                to="/tenant/notifications"
                className="text-xs font-semibold text-teal-700 hover:text-teal-800"
              >
                Open inbox
              </Link>
            </div>
            {overview.recentNotifications.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No rent reminders or alerts yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {overview.recentNotifications.map((n) => (
                  <li key={n.id} className="py-3 first:pt-1 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {n.title}
                        {!n.readAt && (
                          <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                            New
                          </span>
                        )}
                      </p>
                      <span className="shrink-0 text-xs text-slate-400">
                        {formatDateInTimezone(n.createdAt, tz)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Platform Announcements */}
          {(announcements.length > 0 || announcementsError) && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <Megaphone
                  className="h-5 w-5 text-teal-600"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-slate-900">
                  Platform Announcements
                </h2>
              </div>
              {announcementsError ? (
                <p className="mt-3 text-xs text-slate-500">
                  Unable to load announcements right now.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {announcements.map((a) => (
                    <li key={a.id} className="py-3 first:pt-1 last:pb-0">
                      <p className="text-sm font-semibold text-slate-900">
                        {a.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">{a.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
