import {
  Building2,
  DoorOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
import { useAuth } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import { COMMON_TIMEZONES } from '../../lib/landlord';
import {
  fetchLandlordProperties,
  saveLandlordProperty,
} from '../../lib/properties';
import type { PropertyFormInput, PropertySummaryRow } from '../../types/property';

interface LandlordPropertiesPageProps {
  readonly loadProperties?: () => Promise<{
    data: PropertySummaryRow[];
    error: string | null;
  }>;
  readonly onSaveProperty?: (
    input: PropertyFormInput,
  ) => Promise<{ error: string | null }>;
}

type ActiveFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export function LandlordPropertiesPage({
  loadProperties = fetchLandlordProperties,
  onSaveProperty = saveLandlordProperty,
}: LandlordPropertiesPageProps) {
  const { authContext } = useAuth();
  const defaultTimezone = authContext?.landlord?.timezone || 'Asia/Manila';

  const [rows, setRows] = useState<PropertySummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ActiveFilter>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadProperties();
      if (reqIdRef.current !== id) return;
      setRows(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadProperties]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (!modalOpen) return;
    nameInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === 'ACTIVE' && !row.isActive) return false;
      if (filter === 'INACTIVE' && row.isActive) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.address.toLowerCase().includes(q)
      );
    });
  }, [rows, query, filter]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setAddress('');
    setDescription('');
    setContactPhone('');
    setContactEmail('');
    setTimezone(defaultTimezone);
    setIsActive(true);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (row: PropertySummaryRow) => {
    setEditingId(row.id);
    setName(row.name);
    setAddress(row.address);
    setDescription(row.description ?? '');
    setContactPhone(row.contactPhone ?? '');
    setContactEmail(row.contactEmail ?? '');
    setTimezone(row.timezone || defaultTimezone);
    setIsActive(row.isActive);
    setModalError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await onSaveProperty({
        id: editingId,
        name,
        address,
        description,
        contactPhone,
        contactEmail,
        timezone,
        isActive,
      });
      if (res.error) {
        setModalError(res.error);
        return;
      }
      setModalOpen(false);
      setNotice(editingId ? 'Property updated.' : 'Property created.');
      await refresh();
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const trimmedTz = timezone.trim();
  const timezoneOptions =
    !trimmedTz ||
    COMMON_TIMEZONES.includes(trimmedTz as (typeof COMMON_TIMEZONES)[number])
      ? COMMON_TIMEZONES
      : [trimmedTz, ...COMMON_TIMEZONES];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Properties
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage boarding house buildings, contact info shown to tenants, and
            live room occupancy.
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Property</span>
          </button>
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
            placeholder="Search properties…"
            aria-label="Search properties"
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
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
          ))}
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <p className="text-sm text-slate-500">Loading properties…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Building2
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No properties yet
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Add your first boarding house to start creating rooms and onboarding
            tenants.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Property</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((prop) => {
            const pct =
              prop.totalCapacity > 0
                ? Math.min(
                    100,
                    Math.round((prop.activeTenants / prop.totalCapacity) * 100),
                  )
                : 0;

            return (
              <article
                key={prop.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {prop.name}
                      </h2>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {prop.address}
                      </p>
                    </div>
                    <span
                      className={[
                        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                        prop.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600',
                      ].join(' ')}
                    >
                      {prop.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  {prop.description && (
                    <p className="text-sm text-slate-600">{prop.description}</p>
                  )}

                  <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600">
                    <div className="flex items-center justify-between font-medium text-slate-800">
                      <span>
                        {prop.totalRooms} room{prop.totalRooms === 1 ? '' : 's'}{' '}
                        ({prop.occupiedRooms} occupied · {prop.availableRooms}{' '}
                        available
                        {prop.maintenanceRooms > 0
                          ? ` · ${prop.maintenanceRooms} maintenance`
                          : ''}
                        )
                      </span>
                      <span>
                        {prop.activeTenants} / {prop.totalCapacity} beds
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-slate-500">
                    Timezone: {prop.timezone}
                    {prop.contactPhone ? ` · ${prop.contactPhone}` : ''}
                    {prop.contactEmail ? ` · ${prop.contactEmail}` : ''}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <Link
                    to={`/landlord/rooms?property=${encodeURIComponent(prop.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Manage Rooms</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => openEditModal(prop)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Property Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!saving) setModalOpen(false);
            }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Edit property' : 'Add property'}
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {editingId ? 'Edit Property' : 'Add Property'}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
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
              onSubmit={(e) => void handleSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="prop-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Property Name
                </label>
                <input
                  ref={nameInputRef}
                  id="prop-name"
                  type="text"
                  required
                  maxLength={150}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="prop-address"
                  className="block text-sm font-medium text-slate-700"
                >
                  Address
                </label>
                <input
                  id="prop-address"
                  type="text"
                  required
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="prop-phone"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Contact Phone <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="prop-phone"
                    type="tel"
                    maxLength={40}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prop-email"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Contact Email <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="prop-email"
                    type="email"
                    maxLength={254}
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="prop-timezone"
                  className="block text-sm font-medium text-slate-700"
                >
                  Timezone
                </label>
                <select
                  id="prop-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="prop-desc"
                  className="block text-sm font-medium text-slate-700"
                >
                  Description <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="prop-desc"
                  rows={2}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {editingId && (
                <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>Property is active</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {saving
                    ? 'Saving…'
                    : editingId
                      ? 'Save Changes'
                      : 'Create Property'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
