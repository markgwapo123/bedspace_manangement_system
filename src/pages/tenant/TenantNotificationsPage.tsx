import { Bell, Check, CheckCheck, RefreshCw } from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AuthContext } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchTenantNotifications,
  markTenantNotificationsRead,
} from '../../lib/notifications';
import type { NotificationType } from '../../types/database';
import type { TenantNotificationRow } from '../../types/notifications';

interface TenantNotificationsPageProps {
  readonly loadNotifications?: () => Promise<{
    data: TenantNotificationRow[];
    error: string | null;
  }>;
  readonly onMarkRead?: (
    notificationId?: string | null,
  ) => Promise<{ updatedCount: number; error: string | null }>;
}

type InboxFilter = 'ALL' | 'UNREAD' | 'REMINDERS' | 'MANUAL';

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
    label: 'From Landlord',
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

export function TenantNotificationsPage({
  loadNotifications = fetchTenantNotifications,
  onMarkRead = markTenantNotificationsRead,
}: TenantNotificationsPageProps) {
  const auth = useContext(AuthContext);
  const [notifications, setNotifications] = useState<TenantNotificationRow[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<InboxFilter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const isReadOnly = Boolean(
    auth?.authContext?.tenant &&
      (!auth.authContext.tenant.activeTenantId ||
        !auth.authContext.tenant.hasActiveLandlordSubscription),
  );

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadNotifications();
      if (reqIdRef.current !== id) return;
      if (!res.error) setNotifications(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadNotifications]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications],
  );

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'UNREAD') return !n.readAt;
      if (filter === 'REMINDERS') return n.type !== 'MANUAL_ALERT';
      if (filter === 'MANUAL') return n.type === 'MANUAL_ALERT';
      return true;
    });
  }, [notifications, filter]);

  const handleMarkRead = async (notificationId: string | null) => {
    if (isReadOnly) return;
    setBusyId(notificationId ?? 'ALL');
    setError(null);
    try {
      const res = await onMarkRead(notificationId);
      if (res.error) {
        setError(res.error);
        return;
      }
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            One-way rent reminders and alerts from your landlord and BoardMate.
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
            disabled={isReadOnly || unreadCount === 0 || busyId !== null}
            onClick={() => void handleMarkRead(null)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            <span>Mark all as read</span>
          </button>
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
            { key: 'ALL', label: `All (${notifications.length})` },
            { key: 'UNREAD', label: `Unread (${unreadCount})` },
            { key: 'REMINDERS', label: 'Rent Reminders' },
            { key: 'MANUAL', label: 'From Landlord' },
          ] as const
        ).map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={[
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              filter === key
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            ].join(' ')}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && notifications.length === 0 ? (
        <p className="text-sm text-slate-500">Loading notifications…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Bell className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {notifications.length === 0
              ? 'No notifications yet'
              : 'No notifications match this filter'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {notifications.length === 0
              ? 'Upcoming rent reminders, due-today alerts, and landlord notices will appear here.'
              : 'Try choosing another filter above.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const meta = TYPE_META[item.type];
            const isUnread = !item.readAt;
            return (
              <article
                key={item.id}
                className={[
                  'rounded-2xl border bg-white p-5 shadow-xs',
                  isUnread
                    ? 'border-teal-200 ring-1 ring-teal-600/10'
                    : 'border-slate-200',
                ].join(' ')}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          meta.className,
                        ].join(' ')}
                      >
                        {meta.label}
                      </span>
                      {isUnread && (
                        <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                          New
                        </span>
                      )}
                      <h2 className="text-sm font-bold text-slate-900">
                        {item.title}
                      </h2>
                    </div>

                    <p className="text-sm text-slate-700">{item.message}</p>

                    <p className="text-xs text-slate-500">
                      {item.propertyName}
                      {item.billDueDate
                        ? ` · Bill due ${item.billDueDate}`
                        : ''}
                      {item.billBalance !== null
                        ? ` · Balance ${formatPhp(item.billBalance)}`
                        : ''}
                      {' · '}
                      {formatTimestamp(item.sentAt)}
                    </p>
                  </div>

                  {isUnread && !isReadOnly && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      aria-label={`Mark "${item.title}" as read`}
                      onClick={() => void handleMarkRead(item.id)}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {busyId === item.id ? 'Marking…' : 'Mark as read'}
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
