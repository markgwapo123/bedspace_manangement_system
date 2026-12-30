import { Building2, DoorOpen, Mail, Phone, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toSafeErrorMessage } from '../../lib/errors';
import { fetchTenantOverview } from '../../lib/tenantPortal';
import type { TenantOverviewData } from '../../types/tenantPortal';

interface TenantBoardingHousePageProps {
  readonly loadOverview?: () => Promise<{
    data: TenantOverviewData | null;
    error: string | null;
  }>;
}

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function TenantBoardingHousePage({
  loadOverview = fetchTenantOverview,
}: TenantBoardingHousePageProps) {
  const [overview, setOverview] = useState<TenantOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadOverview();
      if (reqIdRef.current !== id) return;
      if (res.data) setOverview(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadOverview]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const tenancy = overview?.activeTenancy ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Boarding House
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Details of your assigned boarding house, room, and provided property
            contacts.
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
        <p className="text-sm text-slate-500">Loading boarding house details…</p>
      ) : !overview ? null : !tenancy ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <Building2
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No Active Boarding House Assignment
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Your previous tenancy has ended. You can still view your historical{' '}
            <Link to="/tenant/rent" className="font-semibold text-teal-700 underline">
              rent bills
            </Link>{' '}
            and{' '}
            <Link to="/tenant/payments" className="font-semibold text-teal-700 underline">
              payment history
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Property Details */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2 text-teal-700">
              <Building2 className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Property Information
              </h2>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <p className="text-lg font-bold text-slate-900">
                  {tenancy.property.name}
                </p>
                <p className="mt-0.5 text-sm text-slate-600">
                  {tenancy.property.address}
                </p>
              </div>

              {tenancy.property.description && (
                <p className="text-sm text-slate-600">
                  {tenancy.property.description}
                </p>
              )}

              <div className="space-y-2 border-t border-slate-100 pt-3 text-sm text-slate-700">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Property Contact
                </p>
                {tenancy.property.contactPhone ||
                tenancy.property.contactEmail ? (
                  <>
                    {tenancy.property.contactPhone && (
                      <p className="flex items-center gap-2">
                        <Phone
                          className="h-4 w-4 text-slate-400"
                          aria-hidden="true"
                        />
                        <span>{tenancy.property.contactPhone}</span>
                      </p>
                    )}
                    {tenancy.property.contactEmail && (
                      <p className="flex items-center gap-2">
                        <Mail
                          className="h-4 w-4 text-slate-400"
                          aria-hidden="true"
                        />
                        <span>{tenancy.property.contactEmail}</span>
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    No property contact details listed.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Assigned Room & Rental Terms */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2 text-teal-700">
              <DoorOpen className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Assigned Room & Terms
              </h2>
            </div>

            {tenancy.room && (
              <div className="mt-4 space-y-2">
                <p className="text-lg font-bold text-slate-900">
                  Room {tenancy.room.roomNumber}
                </p>
                <p className="text-sm text-slate-600">
                  {tenancy.room.roomType} · Capacity: {tenancy.room.capacity}{' '}
                  {tenancy.room.capacity === 1 ? 'person' : 'people'}
                </p>
                {tenancy.room.description && (
                  <p className="text-sm text-slate-600">
                    {tenancy.room.description}
                  </p>
                )}
              </div>
            )}

            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Agreed Monthly Rent</dt>
                <dd className="mt-0.5 font-bold text-teal-700">
                  {formatPhp(tenancy.monthlyRent)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Security Deposit</dt>
                <dd className="mt-0.5 font-semibold text-slate-800">
                  {formatPhp(tenancy.securityDeposit)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Move-in Date</dt>
                <dd className="mt-0.5 font-semibold text-slate-800">
                  {tenancy.moveInDate}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Rent Due Day</dt>
                <dd className="mt-0.5 font-semibold text-slate-800">
                  {tenancy.rentDueDay !== null
                    ? `Day ${tenancy.rentDueDay} of each month`
                    : 'Per bill due date'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}
