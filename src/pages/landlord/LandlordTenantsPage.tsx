import {
  Ban,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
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
import { fetchLandlordProperties, fetchLandlordRooms } from '../../lib/properties';
import {
  buildActivationUrl,
  createTenantWithInvitation,
  fetchLandlordTenants,
  moveOutLandlordTenant,
  reissueTenantInvitation,
  revokeTenantInvitation,
  updateLandlordTenant,
} from '../../lib/tenants';
import type { InvitationStatus, TenantStatus } from '../../types/database';
import type { PropertySummaryRow, RoomSummaryRow } from '../../types/property';
import type {
  IssuedInvitationResult,
  LandlordTenantRow,
  TenantCreateInput,
  TenantUpdateInput,
} from '../../types/tenant';

interface TenantsPageData {
  readonly properties: PropertySummaryRow[];
  readonly rooms: RoomSummaryRow[];
  readonly tenants: LandlordTenantRow[];
  readonly error: string | null;
}

interface LandlordTenantsPageProps {
  readonly loadData?: () => Promise<TenantsPageData>;
  readonly onCreateTenant?: (
    input: TenantCreateInput,
  ) => Promise<{ data: IssuedInvitationResult | null; error: string | null }>;
  readonly onUpdateTenant?: (
    input: TenantUpdateInput,
  ) => Promise<{ error: string | null }>;
  readonly onMoveOutTenant?: (
    tenantId: string,
    moveOutDate?: string,
    reason?: string,
  ) => Promise<{ error: string | null }>;
  readonly onReissueInvite?: (
    tenantId: string,
  ) => Promise<{ data: IssuedInvitationResult | null; error: string | null }>;
  readonly onRevokeInvite?: (
    invitationId: string,
  ) => Promise<{ error: string | null }>;
}

async function defaultLoadData(): Promise<TenantsPageData> {
  const [propRes, roomRes, tenantRes] = await Promise.all([
    fetchLandlordProperties(),
    fetchLandlordRooms(null),
    fetchLandlordTenants(null),
  ]);
  return {
    properties: propRes.data,
    rooms: roomRes.data,
    tenants: tenantRes.data,
    error: propRes.error || roomRes.error || tenantRes.error,
  };
}

type TenantStatusFilter = 'ALL' | TenantStatus;

const TENANT_STATUS_BADGE: Record<
  TenantStatus,
  { label: string; className: string }
> = {
  ACTIVE: { label: 'Active', className: 'bg-emerald-50 text-emerald-700' },
  PENDING_INVITE: {
    label: 'Pending Invite',
    className: 'bg-amber-50 text-amber-800',
  },
  MOVED_OUT: { label: 'Moved Out', className: 'bg-slate-100 text-slate-600' },
};

const INVITE_STATUS_BADGE: Record<
  InvitationStatus,
  { label: string; className: string }
> = {
  PENDING: { label: 'Invite Pending', className: 'bg-sky-50 text-sky-700' },
  ACCEPTED: {
    label: 'Invite Accepted',
    className: 'bg-emerald-50 text-emerald-700',
  },
  EXPIRED: { label: 'Invite Expired', className: 'bg-rose-50 text-rose-700' },
  REVOKED: { label: 'Invite Revoked', className: 'bg-slate-100 text-slate-600' },
};

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function LandlordTenantsPage({
  loadData = defaultLoadData,
  onCreateTenant = createTenantWithInvitation,
  onUpdateTenant = updateLandlordTenant,
  onMoveOutTenant = moveOutLandlordTenant,
  onReissueInvite = reissueTenantInvitation,
  onRevokeInvite = revokeTenantInvitation,
}: LandlordTenantsPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [properties, setProperties] = useState<PropertySummaryRow[]>([]);
  const [rooms, setRooms] = useState<RoomSummaryRow[]>([]);
  const [tenants, setTenants] = useState<LandlordTenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<TenantStatusFilter>('ALL');
  const [query, setQuery] = useState('');

  const rawPropertyParam = searchParams.get('property');
  const propertyFilter = useMemo(() => {
    if (!rawPropertyParam) return 'ALL';
    if (
      properties.length > 0 &&
      !properties.some((p) => p.id === rawPropertyParam)
    ) {
      return 'ALL';
    }
    return rawPropertyParam;
  }, [rawPropertyParam, properties]);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<LandlordTenantRow | null>(
    null,
  );
  const [propertyId, setPropertyId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [moveInDate, setMoveInDate] = useState(getTodayIsoDate());
  const [monthlyRent, setMonthlyRent] = useState('0');
  const [securityDeposit, setSecurityDeposit] = useState('0');
  const [rentDueDay, setRentDueDay] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Move out modal state
  const [moveOutTenant, setMoveOutTenant] = useState<LandlordTenantRow | null>(
    null,
  );
  const [moveOutDate, setMoveOutDate] = useState(getTodayIsoDate());
  const [moveOutReason, setMoveOutReason] = useState('');
  const [movingOut, setMovingOut] = useState(false);
  const [moveOutError, setMoveOutError] = useState<string | null>(null);

  // One-time activation link modal state
  const [issuedInvite, setIssuedInvite] = useState<{
    readonly tenantName: string;
    readonly result: IssuedInvitationResult;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  // Row-level invite action busy state
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const moveOutInputRef = useRef<HTMLInputElement>(null);
  const activationUrlInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData();
      if (reqIdRef.current !== id) return;
      setProperties(res.properties);
      setRooms(res.rooms);
      setTenants(res.tenants);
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
    if (!modalOpen && !moveOutTenant && !issuedInvite) return;
    if (modalOpen) nameInputRef.current?.focus();
    else if (moveOutTenant) moveOutInputRef.current?.focus();
    else if (issuedInvite) activationUrlInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalOpen && !saving) setModalOpen(false);
      else if (moveOutTenant && !movingOut) setMoveOutTenant(null);
      else if (issuedInvite) setIssuedInvite(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, moveOutTenant, issuedInvite, saving, movingOut]);

  const activeProperties = useMemo(
    () => properties.filter((p) => p.isActive),
    [properties],
  );

  const modalProperties = useMemo(() => {
    if (!editingTenant) return activeProperties;
    if (activeProperties.some((p) => p.id === editingTenant.propertyId)) {
      return activeProperties;
    }
    const currentProp = properties.find((p) => p.id === editingTenant.propertyId);
    return currentProp ? [currentProp, ...activeProperties] : activeProperties;
  }, [activeProperties, properties, editingTenant]);

  const getRoomReservedCount = (r: RoomSummaryRow) =>
    r.activeTenantCount + (r.pendingInviteCount ?? 0);

  const getSelectableRooms = useCallback(
    (targetPropertyId: string, currentRoomId: string | null) =>
      rooms.filter((r) => {
        if (r.propertyId !== targetPropertyId) return false;
        if (currentRoomId && r.id === currentRoomId) return true;
        return (
          r.isActive &&
          !r.isUnderMaintenance &&
          getRoomReservedCount(r) < r.capacity
        );
      }),
    [rooms],
  );

  const modalRooms = useMemo(
    () => getSelectableRooms(propertyId, editingTenant?.roomId ?? null),
    [getSelectableRooms, propertyId, editingTenant],
  );

  const selectedModalProperty = useMemo(
    () => properties.find((p) => p.id === propertyId) ?? null,
    [properties, propertyId],
  );

  const selectedModalRoom = useMemo(
    () => rooms.find((r) => r.id === roomId) ?? null,
    [rooms, roomId],
  );

  const hasAnyAvailableRoom = useMemo(
    () =>
      rooms.some(
        (r) =>
          r.isActive &&
          !r.isUnderMaintenance &&
          getRoomReservedCount(r) < r.capacity &&
          activeProperties.some((p) => p.id === r.propertyId),
      ),
    [rooms, activeProperties],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tenants.filter((t) => {
      if (propertyFilter !== 'ALL' && t.propertyId !== propertyFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && t.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.propertyName.toLowerCase().includes(q) ||
        (t.roomNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [tenants, propertyFilter, statusFilter, query]);

  const handlePropertyFilterChange = (next: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'ALL') nextParams.delete('property');
    else nextParams.set('property', next);
    setSearchParams(nextParams, { replace: true });
  };

  const openCreateModal = () => {
    setConfirmRevokeId(null);
    const preferredProp =
      propertyFilter !== 'ALL' &&
      activeProperties.some((p) => p.id === propertyFilter) &&
      getSelectableRooms(propertyFilter, null).length > 0
        ? propertyFilter
        : (activeProperties.find(
            (p) => getSelectableRooms(p.id, null).length > 0,
          )?.id ??
          activeProperties[0]?.id ??
          '');
    const availableInProp = getSelectableRooms(preferredProp, null);
    const defaultRoom = availableInProp[0];

    setEditingTenant(null);
    setPropertyId(preferredProp);
    setRoomId(defaultRoom?.id ?? '');
    setFullName('');
    setEmail('');
    setMoveInDate(getTodayIsoDate());
    setMonthlyRent(defaultRoom ? String(defaultRoom.monthlyRate) : '0');
    setSecurityDeposit('0');
    setRentDueDay('');
    setPhone('');
    setAddress('');
    setEmergencyContact('');
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (tenant: LandlordTenantRow) => {
    setConfirmRevokeId(null);
    setEditingTenant(tenant);
    setPropertyId(tenant.propertyId);
    setRoomId(tenant.roomId ?? '');
    setFullName(tenant.fullName);
    setEmail(tenant.email);
    setMoveInDate(tenant.moveInDate);
    setMonthlyRent(String(tenant.monthlyRent));
    setSecurityDeposit(String(tenant.securityDeposit));
    setRentDueDay(tenant.rentDueDay !== null ? String(tenant.rentDueDay) : '');
    setPhone(tenant.phone ?? '');
    setAddress(tenant.address ?? '');
    setEmergencyContact(tenant.emergencyContact ?? '');
    setModalError(null);
    setModalOpen(true);
  };

  const handleModalPropertyChange = (nextPropertyId: string) => {
    setPropertyId(nextPropertyId);
    const nextRooms = getSelectableRooms(
      nextPropertyId,
      editingTenant?.propertyId === nextPropertyId
        ? editingTenant.roomId
        : null,
    );
    const nextRoom = nextRooms[0];
    setRoomId(nextRoom?.id ?? '');
    if (!editingTenant && nextRoom) {
      setMonthlyRent(String(nextRoom.monthlyRate));
    }
  };

  const handleModalRoomChange = (nextRoomId: string) => {
    setRoomId(nextRoomId);
    if (!editingTenant) {
      const selected = rooms.find((r) => r.id === nextRoomId);
      if (selected) {
        setMonthlyRent(String(selected.monthlyRate));
      }
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setNotice(null);

    const parsedDueDay =
      rentDueDay.trim() === '' ? null : Number(rentDueDay.trim());
    const parsedRent = Number(
      monthlyRent.trim() === '' ? '0' : monthlyRent.trim(),
    );
    const parsedDeposit = Number(
      securityDeposit.trim() === '' ? '0' : securityDeposit.trim(),
    );

    try {
      if (editingTenant) {
        const res = await onUpdateTenant({
          tenantId: editingTenant.id,
          propertyId,
          roomId,
          fullName,
          moveInDate,
          monthlyRent: parsedRent,
          securityDeposit: parsedDeposit,
          rentDueDay: parsedDueDay,
          phone,
          address,
          emergencyContact,
        });
        if (res.error) {
          setModalError(res.error);
          return;
        }
        setModalOpen(false);
        setNotice(`Updated ${fullName.trim()}.`);
        await refresh();
      } else {
        const res = await onCreateTenant({
          propertyId,
          roomId,
          fullName,
          email,
          moveInDate,
          monthlyRent: parsedRent,
          securityDeposit: parsedDeposit,
          rentDueDay: parsedDueDay,
          phone,
          address,
          emergencyContact,
        });
        if (res.error || !res.data) {
          setModalError(res.error ?? 'Failed to create tenant.');
          return;
        }
        setModalOpen(false);
        setCopiedLink(false);
        setCopyFeedback(null);
        setIssuedInvite({ tenantName: fullName.trim(), result: res.data });
        setNotice(`Tenant ${fullName.trim()} created. Share the invitation URL below.`);
        await refresh();
      }
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReissue = async (tenant: LandlordTenantRow) => {
    setConfirmRevokeId(null);
    setBusyTenantId(tenant.id);
    setError(null);
    setNotice(null);
    try {
      const res = await onReissueInvite(tenant.id);
      if (res.error || !res.data) {
        setError(res.error ?? 'Failed to reissue invitation.');
        return;
      }
      setCopiedLink(false);
      setCopyFeedback(null);
      setIssuedInvite({ tenantName: tenant.fullName, result: res.data });
      setNotice(`Generated a new activation link for ${tenant.fullName}.`);
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleRevoke = async (tenant: LandlordTenantRow) => {
    if (!tenant.latestInvitationId) return;
    setBusyTenantId(tenant.id);
    setError(null);
    setNotice(null);
    try {
      const res = await onRevokeInvite(tenant.latestInvitationId);
      if (res.error) {
        setError(res.error);
        return;
      }
      setConfirmRevokeId(null);
      setNotice(`Revoked pending invitation for ${tenant.fullName}.`);
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyTenantId(null);
    }
  };

  const openMoveOutModal = (tenant: LandlordTenantRow) => {
    setConfirmRevokeId(null);
    const today = getTodayIsoDate();
    setMoveOutTenant(tenant);
    setMoveOutDate(today < tenant.moveInDate ? tenant.moveInDate : today);
    setMoveOutReason('');
    setMoveOutError(null);
  };

  const handleMoveOutSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveOutTenant) return;
    setMovingOut(true);
    setMoveOutError(null);
    setNotice(null);
    try {
      const res = await onMoveOutTenant(
        moveOutTenant.id,
        moveOutDate,
        moveOutReason,
      );
      if (res.error) {
        setMoveOutError(res.error);
        return;
      }
      const name = moveOutTenant.fullName;
      setMoveOutTenant(null);
      setNotice(
        `${name} has been moved out. Their room slot is now open and historical records are preserved.`,
      );
      await refresh();
    } catch (err) {
      setMoveOutError(toSafeErrorMessage(err));
    } finally {
      setMovingOut(false);
    }
  };

  const activationUrl = issuedInvite
    ? buildActivationUrl(issuedInvite.result.activationToken)
    : '';

  const handleCopyLink = async () => {
    if (!activationUrl) return;
    try {
      await navigator.clipboard.writeText(activationUrl);
      setCopiedLink(true);
      setCopyFeedback('Activation link copied to clipboard.');
    } catch {
      setCopiedLink(false);
      activationUrlInputRef.current?.focus();
      activationUrlInputRef.current?.select();
      setCopyFeedback('Clipboard unavailable — press Ctrl+C or Cmd+C to copy.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Tenants
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage room assignments, issue secure tenant invitations, and
            process move-outs.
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
            disabled={!hasAnyAvailableRoom}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Tenant</span>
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

      {!loading && !hasAnyAvailableRoom && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          You need at least one active room with available capacity before
          adding a new tenant.{' '}
          <Link to="/landlord/rooms" className="font-semibold underline">
            Manage Rooms
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, or room…"
              aria-label="Search tenants"
              className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <label className="sr-only" htmlFor="tenant-prop-filter">
            Filter by property
          </label>
          <select
            id="tenant-prop-filter"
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
              { key: 'ACTIVE', label: 'Active' },
              { key: 'PENDING_INVITE', label: 'Pending Invite' },
              { key: 'MOVED_OUT', label: 'Moved Out' },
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

      {loading && tenants.length === 0 ? (
        <p className="text-sm text-slate-500">Loading tenants…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Users
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No tenants match this filter
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Add a tenant to assign a room and generate a secure one-time
            activation link.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((tenant) => {
            const statusBadge = TENANT_STATUS_BADGE[tenant.status];
            const inviteBadge =
              tenant.status === 'PENDING_INVITE' &&
              tenant.latestInvitationStatus
                ? INVITE_STATUS_BADGE[tenant.latestInvitationStatus]
                : null;
            const isBusy = busyTenantId === tenant.id;
            const isMovedOut = tenant.status === 'MOVED_OUT';

            return (
              <article
                key={tenant.id}
                className={[
                  'flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs',
                  isMovedOut
                    ? 'border-slate-200/70 opacity-85'
                    : 'border-slate-200',
                ].join(' ')}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {tenant.fullName}
                      </h2>
                      <p className="truncate text-xs text-slate-500">
                        {tenant.email}
                        {tenant.phone ? ` · ${tenant.phone}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={[
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          statusBadge.className,
                        ].join(' ')}
                      >
                        {statusBadge.label}
                      </span>
                      {inviteBadge && (
                        <span
                          className={[
                            'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                            inviteBadge.className,
                          ].join(' ')}
                        >
                          {inviteBadge.label}
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-slate-500">Property / Room</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {tenant.propertyName}
                        {tenant.roomNumber ? ` · Room ${tenant.roomNumber}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Monthly Rent</dt>
                      <dd className="mt-0.5 font-semibold text-teal-700">
                        {formatPhp(tenant.monthlyRent)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Outstanding</dt>
                      <dd
                        className={[
                          'mt-0.5 font-semibold',
                          tenant.outstandingBalance > 0
                            ? 'text-rose-700'
                            : 'text-slate-800',
                        ].join(' ')}
                      >
                        {formatPhp(tenant.outstandingBalance)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Move-in Date</dt>
                      <dd className="mt-0.5 font-medium text-slate-700">
                        {tenant.moveInDate}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Rent Due Day</dt>
                      <dd className="mt-0.5 font-medium text-slate-700">
                        {tenant.rentDueDay !== null
                          ? `Day ${tenant.rentDueDay}`
                          : 'Not set'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">
                        {isMovedOut ? 'Move-out Date' : 'Deposit'}
                      </dt>
                      <dd className="mt-0.5 font-medium text-slate-700">
                        {isMovedOut
                          ? (tenant.moveOutDate ?? '—')
                          : formatPhp(tenant.securityDeposit)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {!isMovedOut && (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    {tenant.status === 'PENDING_INVITE' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReissue(tenant)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reissue Invite</span>
                        </button>
                        {tenant.latestInvitationId &&
                          tenant.latestInvitationStatus === 'PENDING' &&
                          (confirmRevokeId === tenant.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRevoke(tenant)}
                                className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                Confirm Revoke
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmRevokeId(null)}
                                className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRevokeId(tenant.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Revoke Invite</span>
                            </button>
                          ))}
                      </>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(tenant)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openMoveOutModal(tenant)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Move Out</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* One-time Activation Link Modal */}
      {issuedInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => setIssuedInvite(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="One-time activation link"
            className="relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    One-time activation link
                  </h2>
                  <p className="text-xs text-slate-500">
                    For {issuedInvite.tenantName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIssuedInvite(null)}
                aria-label="Close activation link modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 text-sm text-slate-600">
              Share this private link with the tenant so they can create their
              own password and activate their account. For security, this token
              is shown only once and expires in 72 hours.
            </p>

            <div className="mt-4">
              <label
                htmlFor="one-time-activation-url"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Activation URL
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  ref={activationUrlInputRef}
                  id="one-time-activation-url"
                  type="text"
                  readOnly
                  value={activationUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              {copyFeedback && (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-1.5 text-xs font-medium text-teal-700"
                >
                  {copyFeedback}
                </p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Expires:{' '}
                {new Date(issuedInvite.result.expiresAt).toLocaleString()}
              </p>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedInvite(null)}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Tenant Modal */}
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
            aria-label={editingTenant ? 'Edit tenant' : 'Add tenant'}
            className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {editingTenant ? 'Edit Tenant' : 'Add Tenant'}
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
              onSubmit={(e) => void handleFormSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tenant-full-name"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Full Name
                  </label>
                  <input
                    ref={nameInputRef}
                    id="tenant-full-name"
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Carla Reyes"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tenant-email"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Email Address
                  </label>
                  <input
                    id="tenant-email"
                    type="email"
                    required
                    disabled={Boolean(editingTenant)}
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="carla@example.com"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tenant-property"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Property
                  </label>
                  <select
                    id="tenant-property"
                    required
                    value={propertyId}
                    onChange={(e) => handleModalPropertyChange(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select a property</option>
                    {modalProperties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {!p.isActive ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="tenant-room"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Room Assignment
                  </label>
                  <select
                    id="tenant-room"
                    required
                    value={roomId}
                    onChange={(e) => handleModalRoomChange(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select a room</option>
                    {modalRooms.map((r) => {
                      const reserved = getRoomReservedCount(r);
                      const pending = r.pendingInviteCount ?? 0;
                      const flags = [
                        !r.isActive ? 'Inactive' : null,
                        r.isUnderMaintenance ? 'Maintenance' : null,
                        pending > 0 ? `${pending} pending` : null,
                      ]
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <option key={r.id} value={r.id}>
                          Room {r.roomNumber} ({reserved}/{r.capacity}
                          {flags ? `, ${flags}` : ''}) —{' '}
                          {formatPhp(r.monthlyRate)}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {editingTenant &&
                ((selectedModalProperty && !selectedModalProperty.isActive) ||
                  (selectedModalRoom &&
                    (!selectedModalRoom.isActive ||
                      selectedModalRoom.isUnderMaintenance))) && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    The currently selected property or room is inactive or under
                    maintenance. Reassign this tenant to an active room before
                    saving.
                  </p>
                )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="tenant-move-in"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Move-in Date
                  </label>
                  <input
                    id="tenant-move-in"
                    type="date"
                    required
                    value={moveInDate}
                    onChange={(e) => setMoveInDate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tenant-rent"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Monthly Rent (PHP)
                  </label>
                  <input
                    id="tenant-rent"
                    type="number"
                    min={0}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={monthlyRent}
                    onChange={(e) => setMonthlyRent(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tenant-deposit"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Deposit (PHP)
                  </label>
                  <input
                    id="tenant-deposit"
                    type="number"
                    min={0}
                    max={9999999999.99}
                    step="0.01"
                    required
                    value={securityDeposit}
                    onChange={(e) => setSecurityDeposit(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tenant-due-day"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Rent Due Day (1–31){' '}
                    <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="tenant-due-day"
                    type="number"
                    min={1}
                    max={31}
                    step={1}
                    value={rentDueDay}
                    onChange={(e) => setRentDueDay(e.target.value)}
                    placeholder="5"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tenant-phone"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Phone <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="tenant-phone"
                    type="tel"
                    maxLength={40}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0917 123 4567"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tenant-address"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Home Address{' '}
                    <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="tenant-address"
                    type="text"
                    maxLength={300}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tenant-emergency"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Emergency Contact{' '}
                    <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="tenant-emergency"
                    type="text"
                    maxLength={200}
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Name & phone number"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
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
                  disabled={saving || !roomId}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {saving
                    ? 'Saving…'
                    : editingTenant
                      ? 'Save Changes'
                      : 'Create & Generate Invite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Move Out Modal */}
      {moveOutTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!movingOut) setMoveOutTenant(null);
            }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Move out ${moveOutTenant.fullName}`}
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Move Out Tenant
              </h2>
              <button
                type="button"
                disabled={movingOut}
                onClick={() => setMoveOutTenant(null)}
                aria-label="Close move out modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              Moving out <strong>{moveOutTenant.fullName}</strong> frees their
              bed/room slot and revokes any pending activation invite. Billing
              and payment history remain preserved.
            </p>

            {moveOutError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {moveOutError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleMoveOutSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="move-out-date"
                  className="block text-sm font-medium text-slate-700"
                >
                  Move-out Date
                </label>
                <input
                  ref={moveOutInputRef}
                  id="move-out-date"
                  type="date"
                  required
                  min={moveOutTenant.moveInDate}
                  value={moveOutDate}
                  onChange={(e) => setMoveOutDate(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="move-out-reason"
                  className="block text-sm font-medium text-slate-700"
                >
                  Reason <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="move-out-reason"
                  rows={2}
                  maxLength={500}
                  value={moveOutReason}
                  onChange={(e) => setMoveOutReason(e.target.value)}
                  placeholder="End of lease, transferred, etc."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={movingOut}
                  onClick={() => setMoveOutTenant(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={movingOut}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {movingOut ? 'Processing…' : 'Confirm Move Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
