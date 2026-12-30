import {
  DoorOpen,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Users,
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
import { Link, useSearchParams } from 'react-router-dom';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  fetchLandlordProperties,
  fetchLandlordRooms,
  saveLandlordRoom,
} from '../../lib/properties';
import type {
  PropertySummaryRow,
  RoomFormInput,
  RoomStatus,
  RoomSummaryRow,
} from '../../types/property';

interface RoomsPageData {
  readonly properties: PropertySummaryRow[];
  readonly rooms: RoomSummaryRow[];
  readonly error: string | null;
}

interface LandlordRoomsPageProps {
  readonly loadData?: () => Promise<RoomsPageData>;
  readonly onSaveRoom?: (input: RoomFormInput) => Promise<{ error: string | null }>;
}

async function defaultLoadData(): Promise<RoomsPageData> {
  const [propRes, roomRes] = await Promise.all([
    fetchLandlordProperties(),
    fetchLandlordRooms(null),
  ]);
  return {
    properties: propRes.data,
    rooms: roomRes.data,
    error: propRes.error || roomRes.error,
  };
}

type RoomStatusFilter = 'ALL' | RoomStatus | 'INACTIVE';

const STATUS_BADGE: Record<RoomStatus, { label: string; className: string }> = {
  AVAILABLE: { label: 'Available', className: 'bg-emerald-50 text-emerald-700' },
  OCCUPIED: { label: 'Occupied', className: 'bg-sky-50 text-sky-700' },
  FULL: { label: 'Full', className: 'bg-slate-900 text-white' },
  UNDER_MAINTENANCE: {
    label: 'Under Maintenance',
    className: 'bg-amber-50 text-amber-800',
  },
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function LandlordRoomsPage({
  loadData = defaultLoadData,
  onSaveRoom = saveLandlordRoom,
}: LandlordRoomsPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [properties, setProperties] = useState<PropertySummaryRow[]>([]);
  const [rooms, setRooms] = useState<RoomSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<RoomStatusFilter>('ALL');
  const [query, setQuery] = useState('');

  const rawPropertyParam = searchParams.get('property');
  const propertyFilter = useMemo(() => {
    if (!rawPropertyParam) return 'ALL';
    if (properties.length > 0 && !properties.some((p) => p.id === rawPropertyParam)) {
      return 'ALL';
    }
    return rawPropertyParam;
  }, [rawPropertyParam, properties]);

  const [detailRoom, setDetailRoom] = useState<RoomSummaryRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [propertyId, setPropertyId] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [roomType, setRoomType] = useState('');
  const [capacity, setCapacity] = useState('1');
  const [monthlyRate, setMonthlyRate] = useState('0');
  const [description, setDescription] = useState('');
  const [isUnderMaintenance, setIsUnderMaintenance] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const roomNumInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      setProperties(res.properties);
      setRooms(res.rooms);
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

  useEffect(() => {
    if (!modalOpen && !detailRoom) return;
    if (modalOpen) roomNumInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalOpen && !saving) setModalOpen(false);
      else if (detailRoom) setDetailRoom(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, detailRoom, saving]);

  const activeProperties = useMemo(
    () => properties.filter((p) => p.isActive),
    [properties],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (propertyFilter !== 'ALL' && r.propertyId !== propertyFilter) {
        return false;
      }
      if (statusFilter === 'INACTIVE') {
        if (r.isActive) return false;
      } else if (statusFilter !== 'ALL') {
        if (!r.isActive || r.roomStatus !== statusFilter) return false;
      }
      if (!q) return true;
      return (
        r.roomNumber.toLowerCase().includes(q) ||
        r.roomType.toLowerCase().includes(q) ||
        r.propertyName.toLowerCase().includes(q)
      );
    });
  }, [rooms, propertyFilter, statusFilter, query]);

  const handlePropertyFilterChange = (next: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'ALL') {
      nextParams.delete('property');
    } else {
      nextParams.set('property', next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const openCreateModal = () => {
    const defaultProp =
      propertyFilter !== 'ALL' &&
      activeProperties.some((p) => p.id === propertyFilter)
        ? propertyFilter
        : (activeProperties[0]?.id ?? '');
    setEditingId(null);
    setPropertyId(defaultProp);
    setRoomNumber('');
    setRoomType('');
    setCapacity('1');
    setMonthlyRate('0');
    setDescription('');
    setIsUnderMaintenance(false);
    setIsActive(true);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (row: RoomSummaryRow) => {
    setEditingId(row.id);
    setPropertyId(row.propertyId);
    setRoomNumber(row.roomNumber);
    setRoomType(row.roomType);
    setCapacity(String(row.capacity));
    setMonthlyRate(String(row.monthlyRate));
    setDescription(row.description ?? '');
    setIsUnderMaintenance(row.isUnderMaintenance);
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
      const res = await onSaveRoom({
        id: editingId,
        propertyId,
        roomNumber,
        roomType,
        capacity: Number(capacity.trim()),
        monthlyRate: Number(monthlyRate.trim() === '' ? '0' : monthlyRate.trim()),
        description,
        isUnderMaintenance,
        isActive,
      });
      if (res.error) {
        setModalError(res.error);
        return;
      }
      setModalOpen(false);
      setNotice(editingId ? 'Room updated.' : 'Room created.');
      await refresh();
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Rooms
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Room occupancy, derived availability statuses, and active tenant
            billing summaries.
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
            disabled={activeProperties.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Room</span>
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

      {!loading && activeProperties.length === 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          Add an active boarding house property first before creating rooms.{' '}
          <Link to="/landlord/properties" className="font-semibold underline">
            Go to Properties
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative sm:w-56">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search room number or type…"
              aria-label="Search rooms"
              className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <label className="sr-only" htmlFor="room-prop-filter">
            Filter by property
          </label>
          <select
            id="room-prop-filter"
            value={propertyFilter}
            onChange={(e) => handlePropertyFilterChange(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="ALL">All Properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'AVAILABLE', label: 'Available' },
              { key: 'OCCUPIED', label: 'Occupied' },
              { key: 'FULL', label: 'Full' },
              { key: 'UNDER_MAINTENANCE', label: 'Maintenance' },
              { key: 'INACTIVE', label: 'Inactive' },
            ] as const
          ).map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={statusFilter === key}
              onClick={() => setStatusFilter(key)}
              className={[
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                statusFilter === key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading && rooms.length === 0 ? (
        <p className="text-sm text-slate-500">Loading rooms…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <DoorOpen
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No rooms match this filter
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Create rooms under your properties to track capacity, rates, and
            active tenants.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((room) => {
            const badge = room.isActive
              ? STATUS_BADGE[room.roomStatus]
              : { label: 'Inactive', className: 'bg-slate-100 text-slate-600' };
            const pct =
              room.capacity > 0
                ? Math.min(
                    100,
                    Math.round((room.activeTenantCount / room.capacity) * 100),
                  )
                : 0;

            return (
              <article
                key={room.id}
                className={[
                  'flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs',
                  room.isActive
                    ? 'border-slate-200'
                    : 'border-slate-200/70 opacity-80',
                ].join(' ')}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        Room {room.roomNumber}
                      </h2>
                      <p className="truncate text-xs text-slate-500">
                        {room.propertyName} · {room.roomType}
                      </p>
                    </div>
                    <span
                      className={[
                        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                        badge.className,
                      ].join(' ')}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <p className="text-sm font-semibold text-teal-700">
                    {formatPhp(room.monthlyRate)}{' '}
                    <span className="font-normal text-slate-500">/ month</span>
                  </p>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        Occupancy
                      </span>
                      <span className="font-semibold text-slate-800">
                        {room.activeTenantCount} / {room.capacity}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-teal-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-700">
                      Paid {room.paidBills}
                    </span>
                    <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-700">
                      Partial {room.partialBills}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                      Unpaid {room.unpaidBills}
                    </span>
                    <span className="rounded bg-rose-50 px-2 py-0.5 text-rose-700">
                      Overdue {room.overdueBills}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setDetailRoom(room)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>View Details</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(room)}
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

      {/* Room Detail Modal */}
      {detailRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => setDetailRoom(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Room ${detailRoom.roomNumber} details`}
            className="relative z-10 max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Room {detailRoom.roomNumber}
                </h2>
                <p className="text-sm text-slate-600">
                  {detailRoom.propertyName} · {detailRoom.roomType} ·{' '}
                  {formatPhp(detailRoom.monthlyRate)}/mo
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRoom(null)}
                aria-label="Close room details"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {detailRoom.description && (
              <p className="mt-3 text-sm text-slate-600">
                {detailRoom.description}
              </p>
            )}

            <div className="mt-5">
              <h3 className="text-sm font-semibold text-slate-900">
                Active Tenants ({detailRoom.activeTenantCount} /{' '}
                {detailRoom.capacity})
              </h3>
              {detailRoom.activeTenants.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No active tenants assigned to this room yet.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {detailRoom.activeTenants.map((tenant) => (
                    <li
                      key={tenant.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {tenant.fullName}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {tenant.email} · Move-in {tenant.moveInDate}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-slate-700">
                        {formatPhp(tenant.monthlyRent)}/mo
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Room Modal */}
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
            aria-label={editingId ? 'Edit room' : 'Add room'}
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {editingId ? 'Edit Room' : 'Add Room'}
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
                  htmlFor="room-property"
                  className="block text-sm font-medium text-slate-700"
                >
                  Property
                </label>
                <select
                  id="room-property"
                  required
                  disabled={Boolean(editingId)}
                  value={propertyId}
                  onChange={(e) => setPropertyId(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                >
                  <option value="">Select a property</option>
                  {(editingId ? properties : activeProperties).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="room-number"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Room Number / Name
                  </label>
                  <input
                    ref={roomNumInputRef}
                    id="room-number"
                    type="text"
                    required
                    maxLength={40}
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    placeholder="101"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="room-type"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Room Type
                  </label>
                  <input
                    id="room-type"
                    type="text"
                    required
                    maxLength={60}
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    placeholder="Bedspace / Single / Studio"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="room-capacity"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Max Capacity (beds)
                  </label>
                  <input
                    id="room-capacity"
                    type="number"
                    min={1}
                    max={500}
                    step={1}
                    required
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="room-rate"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Monthly Rate (PHP)
                  </label>
                  <input
                    id="room-rate"
                    type="number"
                    min={0}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={monthlyRate}
                    onChange={(e) => setMonthlyRate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="room-desc"
                  className="block text-sm font-medium text-slate-700"
                >
                  Description <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="room-desc"
                  rows={2}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={isUnderMaintenance}
                    onChange={(e) => setIsUnderMaintenance(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>Mark as Under Maintenance</span>
                </label>
                {editingId && (
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600"
                    />
                    <span>Room is active</span>
                  </label>
                )}
              </div>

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
                      : 'Create Room'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
