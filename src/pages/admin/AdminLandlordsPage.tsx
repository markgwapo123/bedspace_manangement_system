import { RefreshCw, Search, ShieldCheck, ShieldOff, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  activateLandlordSubscription,
  disableLandlordSubscription,
  fetchAdminLandlords,
  setUserAccountStatus,
} from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import type {
  AdminLandlordRow,
  SubscriptionActivationInput,
} from '../../types/admin';
import type { AccountStatus } from '../../types/database';

interface AdminLandlordsPageProps {
  readonly mode?: 'landlords' | 'subscriptions';
  readonly loadLandlords?: () => Promise<{
    data: AdminLandlordRow[];
    error: string | null;
  }>;
  readonly onActivateSubscription?: (
    input: SubscriptionActivationInput,
  ) => Promise<{ error: string | null }>;
  readonly onDisableSubscription?: (
    landlordId: string,
    reason?: string,
  ) => Promise<{ error: string | null }>;
  readonly onSetAccountStatus?: (
    userId: string,
    status: AccountStatus,
  ) => Promise<{ error: string | null }>;
}

type EffectiveStatus = 'TRIAL' | 'ACTIVE' | 'EXPIRED' | 'DISABLED';
type StatusFilter = 'ALL' | EffectiveStatus;

function getEffectiveStatus(row: AdminLandlordRow): EffectiveStatus {
  if (row.subscriptionStatus === 'DISABLED') return 'DISABLED';
  if (!row.subscriptionActive) return 'EXPIRED';
  return row.subscriptionStatus === 'TRIAL' ? 'TRIAL' : 'ACTIVE';
}

const BADGE_STYLE: Record<EffectiveStatus, { label: string; className: string }> = {
  DISABLED: { label: 'Disabled', className: 'bg-rose-50 text-rose-700' },
  EXPIRED: { label: 'Expired', className: 'bg-amber-50 text-amber-800' },
  TRIAL: { label: 'Trial', className: 'bg-sky-50 text-sky-700' },
  ACTIVE: { label: 'Active', className: 'bg-emerald-50 text-emerald-700' },
};

export function AdminLandlordsPage({
  mode = 'landlords',
  loadLandlords = fetchAdminLandlords,
  onActivateSubscription = activateLandlordSubscription,
  onDisableSubscription = disableLandlordSubscription,
  onSetAccountStatus = setUserAccountStatus,
}: AdminLandlordsPageProps) {
  const [rows, setRows] = useState<AdminLandlordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('ALL');

  const [activatingRow, setActivatingRow] = useState<AdminLandlordRow | null>(
    null,
  );
  const [confirmDisableId, setConfirmDisableId] = useState<string | null>(null);
  const [months, setMonths] = useState('1');
  const [planName, setPlanName] = useState('STANDARD');
  const [amount, setAmount] = useState('0');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [busyLandlordId, setBusyLandlordId] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const monthsInputRef = useRef<HTMLInputElement>(null);

  const isModalSubmitting =
    activatingRow !== null && busyLandlordId === activatingRow.landlordId;

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadLandlords();
      if (reqIdRef.current !== id) return;
      setRows(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadLandlords]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (!activatingRow) return;
    monthsInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isModalSubmitting) {
        setActivatingRow(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activatingRow, isModalSubmitting]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter !== 'ALL' && getEffectiveStatus(row) !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        row.businessName.toLowerCase().includes(q) ||
        row.ownerName.toLowerCase().includes(q) ||
        row.ownerEmail.toLowerCase().includes(q)
      );
    });
  }, [rows, query, filter]);

  const openActivateModal = (row: AdminLandlordRow) => {
    setConfirmDisableId(null);
    setActivatingRow(row);
    setMonths('1');
    setPlanName(
      row.planName && row.planName !== 'TRIAL' && row.planName !== 'NONE'
        ? row.planName
        : 'STANDARD',
    );
    setAmount('0');
    setReferenceNumber('');
    setNotes('');
    setModalError(null);
  };

  const handleActivateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activatingRow) return;
    setModalError(null);
    setBusyLandlordId(activatingRow.landlordId);
    try {
      const parsedMonths = Number(months.trim());
      const parsedAmount = Number(amount.trim() === '' ? '0' : amount.trim());
      const res = await onActivateSubscription({
        landlordId: activatingRow.landlordId,
        months: parsedMonths,
        planName,
        amount: parsedAmount,
        referenceNumber: referenceNumber || undefined,
        notes: notes || undefined,
      });
      if (res.error) {
        setModalError(res.error);
        return;
      }
      const targetName = activatingRow.businessName;
      setActivatingRow(null);
      setNotice(`Subscription updated for ${targetName}.`);
      await refresh();
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setBusyLandlordId(null);
    }
  };

  const handleDisableSub = async (row: AdminLandlordRow) => {
    setBusyLandlordId(row.landlordId);
    setConfirmDisableId(null);
    setError(null);
    setNotice(null);
    try {
      const res = await onDisableSubscription(
        row.landlordId,
        'Disabled by Super Admin',
      );
      if (res.error) {
        setError(res.error);
        return;
      }
      setNotice(
        `Subscription disabled for ${row.businessName}. All records preserved.`,
      );
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyLandlordId(null);
    }
  };

  const handleAccountStatusChange = async (
    row: AdminLandlordRow,
    nextStatus: AccountStatus,
  ) => {
    if (nextStatus === row.accountStatus) return;
    setBusyLandlordId(row.landlordId);
    setError(null);
    setNotice(null);
    try {
      const res = await onSetAccountStatus(row.userId, nextStatus);
      if (res.error) {
        setError(res.error);
        return;
      }
      setNotice(`Account status for ${row.ownerEmail} set to ${nextStatus}.`);
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyLandlordId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {mode === 'subscriptions'
              ? 'Subscriptions'
              : 'Landlord Monitoring'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'subscriptions'
              ? 'Manually activate, renew, reactivate, or disable landlord subscriptions.'
              : 'Monitor registered landlords, portfolios, account states, and subscriptions.'}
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

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search landlords or email…"
            aria-label="Search landlords"
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'TRIAL', 'ACTIVE', 'EXPIRED', 'DISABLED'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                aria-pressed={filter === st}
                onClick={() => setFilter(st)}
                className={[
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  filter === st
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                ].join(' ')}
              >
                {st}
              </button>
            ),
          )}
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <p className="text-sm text-slate-500">Loading landlords…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No landlords match the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => {
            const effectiveStatus = getEffectiveStatus(row);
            const badge = BADGE_STYLE[effectiveStatus];
            const endDate =
              row.subscriptionStatus === 'TRIAL'
                ? row.trialEndsAt
                : (row.currentPeriodEndsAt ?? row.trialEndsAt);
            const rowBusy = busyLandlordId === row.landlordId;

            return (
              <article
                key={row.landlordId}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {row.businessName}
                      </h2>
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          badge.className,
                        ].join(' ')}
                      >
                        {badge.label}
                      </span>
                      {row.accountStatus !== 'ACTIVE' && (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          Account {row.accountStatus}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-sm text-slate-600">
                      {row.ownerName || 'Unnamed'} · {row.ownerEmail}
                    </p>
                    <p className="text-xs text-slate-500">
                      {row.propertyCount} properties · {row.roomCount} rooms ·{' '}
                      {row.activeTenantCount} active tenants · Plan:{' '}
                      <span className="font-medium text-slate-700">
                        {row.planName}
                      </span>
                      {endDate
                        ? ` · Ends ${new Date(endDate).toLocaleDateString()}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openActivateModal(row)}
                      disabled={rowBusy}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {effectiveStatus === 'ACTIVE' ? 'Renew' : 'Activate'}
                      </span>
                    </button>

                    {row.subscriptionStatus !== 'DISABLED' &&
                      (confirmDisableId === row.landlordId ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDisableSub(row)}
                            disabled={rowBusy}
                            className="rounded-lg bg-rose-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                          >
                            Confirm Disable
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDisableId(null)}
                            className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDisableId(row.landlordId)}
                          disabled={rowBusy}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Disable Sub</span>
                        </button>
                      ))}

                    <label className="sr-only" htmlFor={`acct-${row.userId}`}>
                      Account status for {row.businessName}
                    </label>
                    <select
                      id={`acct-${row.userId}`}
                      value={row.accountStatus}
                      disabled={rowBusy}
                      onChange={(e) =>
                        void handleAccountStatusChange(
                          row,
                          e.target.value as AccountStatus,
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ACTIVE">Account: Active</option>
                      <option value="SUSPENDED">Account: Suspended</option>
                      <option value="DISABLED">Account: Disabled</option>
                    </select>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Activate / Renew Subscription Modal */}
      {activatingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!isModalSubmitting) setActivatingRow(null);
            }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Activate subscription"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Activate / Renew Subscription
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {activatingRow.businessName} ({activatingRow.ownerEmail})
                </p>
              </div>
              <button
                type="button"
                disabled={isModalSubmitting}
                onClick={() => setActivatingRow(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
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
              onSubmit={(e) => void handleActivateSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="sub-months"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Months (1–36)
                  </label>
                  <input
                    ref={monthsInputRef}
                    id="sub-months"
                    type="number"
                    min={1}
                    max={36}
                    step={1}
                    required
                    value={months}
                    onChange={(e) => setMonths(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sub-amount"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Amount (PHP)
                  </label>
                  <input
                    id="sub-amount"
                    type="number"
                    min={0}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="sub-plan"
                  className="block text-sm font-medium text-slate-700"
                >
                  Plan Name
                </label>
                <input
                  id="sub-plan"
                  type="text"
                  required
                  maxLength={60}
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="sub-ref"
                  className="block text-sm font-medium text-slate-700"
                >
                  Reference Number <span className="text-slate-400">(optional)</span>
                </label>
                <input
                  id="sub-ref"
                  type="text"
                  maxLength={120}
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="sub-notes"
                  className="block text-sm font-medium text-slate-700"
                >
                  Notes <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="sub-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isModalSubmitting}
                  onClick={() => setActivatingRow(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isModalSubmitting}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {isModalSubmitting ? 'Saving…' : 'Confirm Activation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
