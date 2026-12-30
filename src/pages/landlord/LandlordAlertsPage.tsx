import {
  Bell,
  CheckCheck,
  Clock,
  Play,
  RefreshCw,
  Search,
  Send,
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
import { Link } from 'react-router-dom';
import { useModalFocus } from '../../hooks/useModalFocus';
import { fetchLandlordBills } from '../../lib/billing';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchLandlordNotifications,
  runLandlordDueReminders,
  sendManualRentAlert,
} from '../../lib/notifications';
import { fetchLandlordTenants } from '../../lib/tenants';
import type { LandlordBillRow } from '../../types/billing';
import type { NotificationType } from '../../types/database';
import type {
  LandlordNotificationRow,
  ManualAlertInput,
  ReminderRunSummary,
} from '../../types/notifications';
import type { LandlordTenantRow } from '../../types/tenant';

interface AlertsPageData {
  readonly tenants: LandlordTenantRow[];
  readonly bills: LandlordBillRow[];
  readonly notifications: LandlordNotificationRow[];
  readonly error: string | null;
  readonly tenantsOk?: boolean;
  readonly billsOk?: boolean;
  readonly notificationsOk?: boolean;
}

interface LandlordAlertsPageProps {
  readonly loadData?: () => Promise<AlertsPageData>;
  readonly onSendManual?: (
    input: ManualAlertInput,
  ) => Promise<{ error: string | null }>;
  readonly onRunSweep?: () => Promise<{
    data: ReminderRunSummary | null;
    error: string | null;
  }>;
}

async function defaultLoadData(): Promise<AlertsPageData> {
  const [tenantRes, billRes, notifRes] = await Promise.all([
    fetchLandlordTenants(null),
    fetchLandlordBills(),
    fetchLandlordNotifications(),
  ]);
  return {
    tenants: tenantRes.data,
    bills: billRes.data,
    notifications: notifRes.data,
    error: tenantRes.error || billRes.error || notifRes.error,
    tenantsOk: !tenantRes.error,
    billsOk: !billRes.error,
    notificationsOk: !notifRes.error,
  };
}

type TypeFilter = 'ALL' | NotificationType;

const TYPE_META: Record<
  NotificationType,
  { label: string; className: string }
> = {
  UPCOMING_5D: {
    label: '5-Day Reminder',
    className: 'bg-sky-50 text-sky-700',
  },
  DUE_TODAY: {
    label: 'Due Today',
    className: 'bg-amber-50 text-amber-800',
  },
  OVERDUE_DAILY: {
    label: 'Overdue Alert',
    className: 'bg-rose-50 text-rose-700',
  },
  MANUAL_ALERT: {
    label: 'Manual Alert',
    className: 'bg-teal-50 text-teal-800',
  },
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatTimestamp(iso: string): string {
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleString();
}

export function LandlordAlertsPage({
  loadData = defaultLoadData,
  onSendManual = sendManualRentAlert,
  onRunSweep = runLandlordDueReminders,
}: LandlordAlertsPageProps) {
  const [tenants, setTenants] = useState<LandlordTenantRow[]>([]);
  const [bills, setBills] = useState<LandlordBillRow[]>([]);
  const [notifications, setNotifications] = useState<LandlordNotificationRow[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [query, setQuery] = useState('');
  const [runningSweep, setRunningSweep] = useState(false);

  // Send Manual Alert modal
  const [modalOpen, setModalOpen] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [billId, setBillId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeModal = useCallback(() => setModalOpen(false), []);
  useModalFocus(modalOpen, modalRef, closeModal, !sending);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      if (res.tenantsOk ?? !res.error) setTenants(res.tenants);
      if (res.billsOk ?? !res.error) setBills(res.bills);
      if (res.notificationsOk ?? !res.error) setNotifications(res.notifications);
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
    () => tenants.filter((t) => t.status === 'ACTIVE'),
    [tenants],
  );

  const tenantOpenBills = useMemo(
    () =>
      bills.filter(
        (b) =>
          b.tenantId === tenantId &&
          b.effectiveStatus !== 'VOID' &&
          b.balance > 0,
      ),
    [bills, tenantId],
  );

  const stats = useMemo(() => {
    let unread = 0;
    let automated = 0;
    let manual = 0;
    for (const n of notifications) {
      if (!n.readAt) unread += 1;
      if (n.type === 'MANUAL_ALERT') manual += 1;
      else automated += 1;
    }
    return { total: notifications.length, unread, automated, manual };
  }, [notifications]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notifications.filter((n) => {
      if (typeFilter !== 'ALL' && n.type !== typeFilter) return false;
      if (!q) return true;
      return (
        n.tenantName.toLowerCase().includes(q) ||
        n.propertyName.toLowerCase().includes(q) ||
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q)
      );
    });
  }, [notifications, typeFilter, query]);

  const openManualModal = () => {
    const first = activeTenants[0];
    setTenantId(first?.id ?? '');
    setBillId('');
    setTitle('');
    setMessage('');
    setModalError(null);
    setModalOpen(true);
  };

  const handleRunSweep = async () => {
    setRunningSweep(true);
    setError(null);
    setNotice(null);
    try {
      const res = await onRunSweep();
      if (res.error || !res.data) {
        setError(res.error ?? 'Unable to run automated reminder check.');
        return;
      }
      const totalSent =
        res.data.upcoming5dSent +
        res.data.dueTodaySent +
        res.data.overdueDailySent;
      const overdueNote =
        res.data.billsMarkedOverdue > 0
          ? ` ${res.data.billsMarkedOverdue} bill(s) marked overdue.`
          : '';
      setNotice(
        totalSent > 0
          ? `Automated check complete: ${totalSent} alert(s) sent (${res.data.upcoming5dSent} upcoming, ${res.data.dueTodaySent} due today, ${res.data.overdueDailySent} overdue).${overdueNote}`
          : `Automated check complete: all eligible due/overdue reminders for today have already been sent.${overdueNote}`,
      );
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setRunningSweep(false);
    }
  };

  const handleSendSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await onSendManual({
        tenantId,
        title,
        message,
        billId: billId || null,
      });
      if (res.error) {
        setModalError(res.error);
        return;
      }
      setModalOpen(false);
      setNotice('One-way rent alert sent to the tenant.');
      await refresh();
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Rent Alerts
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Automated 5-day, due-today, and daily overdue reminders plus one-way
            manual tenant alerts.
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
            onClick={() => void handleRunSweep()}
            disabled={runningSweep || loading}
            className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>
              {runningSweep ? 'Checking…' : 'Run Automated Check'}
            </span>
          </button>
          <button
            type="button"
            disabled={activeTenants.length === 0}
            onClick={openManualModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Send Manual Alert</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Sent</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Unread by Tenant</p>
          <p className="mt-1 text-lg font-bold text-amber-700">{stats.unread}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Automated</p>
          <p className="mt-1 text-lg font-bold text-teal-700">
            {stats.automated}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Manual Alerts</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {stats.manual}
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

      {!loading && !error && activeTenants.length === 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          Add and activate tenants before sending rent alerts.{' '}
          <Link to="/landlord/tenants" className="font-semibold underline">
            Manage Tenants
          </Link>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tenant, title, message…"
            aria-label="Search rent alerts"
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'UPCOMING_5D', label: '5-Day' },
              { key: 'DUE_TODAY', label: 'Due Today' },
              { key: 'OVERDUE_DAILY', label: 'Overdue' },
              { key: 'MANUAL_ALERT', label: 'Manual' },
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

      {/* Alert List */}
      {loading && notifications.length === 0 ? (
        <p className="text-sm text-slate-500">Loading rent alerts…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Bell className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {notifications.length === 0
              ? 'No rent alerts sent yet'
              : 'No alerts match this filter'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {notifications.length === 0
              ? 'Scheduled 5-day, due-date, and overdue reminders or manual alerts will appear here.'
              : 'Try adjusting your search or alert type filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const meta = TYPE_META[item.type];
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          meta.className,
                        ].join(' ')}
                      >
                        {meta.label}
                      </span>
                      <h2 className="text-sm font-bold text-slate-900">
                        {item.title}
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500">
                      To <strong>{item.tenantName}</strong> ·{' '}
                      {item.propertyName}
                      {item.roomNumber ? ` · Room ${item.roomNumber}` : ''}
                      {item.billDueDate
                        ? ` · Bill due ${item.billDueDate}`
                        : ''}
                      {item.billBalance !== null
                        ? ` (Bal: ${formatPhp(item.billBalance)})`
                        : ''}
                    </p>
                    <p className="pt-1 text-sm text-slate-700">
                      {item.message}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-row items-center gap-2 sm:flex-col sm:items-end">
                    <span className="text-xs text-slate-400">
                      {formatTimestamp(item.sentAt)}
                    </span>
                    {item.readAt ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <CheckCheck className="h-3 w-3" aria-hidden="true" />
                        <span>Read</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        <span>Unread</span>
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Send Manual Alert Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!sending) setModalOpen(false);
            }}
          />
          <div
            ref={modalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-alert-modal-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2
                  id="manual-alert-modal-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Send Manual Alert
                </h2>
                <p className="text-xs text-slate-500">
                  One-way notification delivered straight to the tenant&apos;s
                  inbox.
                </p>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {modalError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSendSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="alert-tenant"
                  className="block text-sm font-medium text-slate-700"
                >
                  Active Tenant
                </label>
                <select
                  id="alert-tenant"
                  required
                  value={tenantId}
                  onChange={(e) => {
                    setTenantId(e.target.value);
                    setBillId('');
                  }}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select tenant</option>
                  {activeTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} — {t.propertyName} Room {t.roomNumber}
                    </option>
                  ))}
                </select>
              </div>

              {tenantOpenBills.length > 0 && (
                <div>
                  <label
                    htmlFor="alert-bill"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Link to Open Bill{' '}
                    <span className="text-slate-400">(optional)</span>
                  </label>
                  <select
                    id="alert-bill"
                    value={billId}
                    onChange={(e) => setBillId(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">No specific bill</option>
                    {tenantOpenBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        Due {b.dueDate} ({b.billingPeriodStart}–
                        {b.billingPeriodEnd}) — Balance {formatPhp(b.balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="alert-title"
                  className="block text-sm font-medium text-slate-700"
                >
                  Alert Title
                </label>
                <input
                  id="alert-title"
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Rent Payment Reminder"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="alert-message"
                  className="block text-sm font-medium text-slate-700"
                >
                  Message
                </label>
                <textarea
                  id="alert-message"
                  rows={4}
                  required
                  maxLength={1000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write a clear, concise reminder for the tenant…"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {sending ? 'Sending…' : 'Send Alert'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
