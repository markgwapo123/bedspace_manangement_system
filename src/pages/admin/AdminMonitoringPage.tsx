import { RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAdminProperties, fetchAdminTenants } from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import type { AdminPropertyRow, AdminTenantRow } from '../../types/admin';

interface AdminMonitoringPageProps {
  readonly resource: 'properties' | 'tenants';
}

export function AdminMonitoringPage({ resource }: AdminMonitoringPageProps) {
  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [tenants, setTenants] = useState<AdminTenantRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      if (resource === 'properties') {
        const res = await fetchAdminProperties();
        if (reqIdRef.current !== id) return;
        setProperties(res.data);
        setError(res.error);
      } else {
        const res = await fetchAdminTenants();
        if (reqIdRef.current !== id) return;
        setTenants(res.data);
        setError(res.error);
      }
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [resource]);

  useEffect(() => {
    setQuery('');
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const filteredProperties = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || p.address.toLowerCase().includes(q),
    );
  }, [properties, query]);

  const filteredTenants = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.fullName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q),
    );
  }, [tenants, query]);

  const isProperties = resource === 'properties';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isProperties ? 'Properties Monitoring' : 'Tenants Monitoring'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isProperties
              ? 'Read-only platform-wide directory of registered boarding houses.'
              : 'Read-only platform-wide directory of tenant rental records.'}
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

      <div className="relative max-w-xs">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label={isProperties ? 'Search properties' : 'Search tenants'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isProperties ? 'Search properties…' : 'Search tenants…'}
          className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
        />
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading records…</p>
      ) : isProperties ? (
        filteredProperties.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No properties found.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredProperties.map((prop) => (
              <div
                key={prop.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    {prop.name}
                  </h2>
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
                <p className="mt-1 text-sm text-slate-600">{prop.address}</p>
                <p className="mt-2 text-xs text-slate-500">
                  Timezone: {prop.timezone} · Created{' '}
                  {new Date(prop.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>
        )
      ) : filteredTenants.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No tenants found.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Tenant</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Monthly Rent</th>
                <th className="px-4 py-3 font-semibold">Move-In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTenants.map((tenant) => (
                <tr key={tenant.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">
                      {tenant.fullName}
                    </p>
                    <p className="text-xs text-slate-500">{tenant.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {tenant.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    PHP {tenant.monthlyRent.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {tenant.moveInDate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
