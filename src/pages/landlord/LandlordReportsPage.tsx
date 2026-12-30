import {
  BarChart3,
  Building2,
  Download,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  buildOperationalReportCsv,
  fetchLandlordOperationalReport,
  validateReportDateRange,
} from '../../lib/expensesReports';
import { fetchLandlordProperties } from '../../lib/properties';
import type { OperationalReportData } from '../../types/expensesReports';
import type { PropertySummaryRow } from '../../types/property';

interface ReportsLoadResult {
  readonly properties: PropertySummaryRow[];
  readonly report: OperationalReportData | null;
  readonly error: string | null;
  readonly propertiesOk?: boolean;
}

interface LandlordReportsPageProps {
  readonly loadReport?: (params: {
    readonly startDate: string;
    readonly endDate: string;
    readonly propertyId: string | null;
  }) => Promise<ReportsLoadResult>;
}

async function defaultLoadReport(params: {
  readonly startDate: string;
  readonly endDate: string;
  readonly propertyId: string | null;
}): Promise<ReportsLoadResult> {
  const [propRes, repRes] = await Promise.all([
    fetchLandlordProperties(),
    fetchLandlordOperationalReport(params),
  ]);
  return {
    properties: propRes.data,
    report: repRes.data,
    error: repRes.error || propRes.error,
    propertiesOk: !propRes.error,
  };
}

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetRange(
  preset: 'this_month' | 'last_30' | 'quarter' | 'ytd',
): { start: string; end: string } {
  const now = new Date();
  const end = toIsoDate(now);
  if (preset === 'this_month') {
    const start = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
    const lastDay = toIsoDate(
      new Date(now.getFullYear(), now.getMonth() + 1, 0),
    );
    return { start, end: lastDay };
  }
  if (preset === 'last_30') {
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 29);
    return { start: toIsoDate(startDate), end };
  }
  if (preset === 'quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    return {
      start: toIsoDate(new Date(now.getFullYear(), qStartMonth, 1)),
      end,
    };
  }
  return { start: toIsoDate(new Date(now.getFullYear(), 0, 1)), end };
}

export function LandlordReportsPage({
  loadReport = defaultLoadReport,
}: LandlordReportsPageProps) {
  const initialRange = useMemo(() => getPresetRange('ytd'), []);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [propertyId, setPropertyId] = useState<string>('ALL');

  const [properties, setProperties] = useState<PropertySummaryRow[]>([]);
  const [report, setReport] = useState<OperationalReportData | null>(null);
  const [loadedRange, setLoadedRange] = useState<{
    readonly startDate: string;
    readonly endDate: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const rangeValidationError = useMemo(
    () => validateReportDateRange(startDate, endDate),
    [startDate, endDate],
  );

  const refresh = useCallback(async () => {
    const rangeErr = validateReportDateRange(startDate, endDate);
    if (rangeErr) {
      setError(rangeErr);
      setLoading(false);
      return;
    }

    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadReport({
        startDate,
        endDate,
        propertyId: propertyId === 'ALL' ? null : propertyId,
      });
      if (reqIdRef.current !== id) return;
      if (res.propertiesOk ?? !res.error) setProperties(res.properties);
      if (res.report) {
        setReport(res.report);
        setLoadedRange({ startDate, endDate });
      }
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadReport, startDate, endDate, propertyId]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const applyPreset = (preset: 'this_month' | 'last_30' | 'quarter' | 'ytd') => {
    const range = getPresetRange(preset);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  const canExport = Boolean(
    report &&
      loadedRange &&
      !loading &&
      !rangeValidationError &&
      loadedRange.startDate === startDate &&
      loadedRange.endDate === endDate,
  );

  const handleExportCsv = () => {
    if (!report || !loadedRange || !canExport) return;
    const csv = buildOperationalReportCsv(
      report,
      loadedRange.startDate,
      loadedRange.endDate,
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `boardmate-report-${loadedRange.startDate}-to-${loadedRange.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const maxTrendVal = useMemo(() => {
    if (!report) return 1;
    let max = 1;
    for (const m of report.monthlyTrend) {
      max = Math.max(max, m.rentBilled, m.rentCollected, m.expenses);
    }
    return max;
  }, [report]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Reports & Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Rental collections, outstanding balances, occupancy, operating
            expenses, and net income.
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
            onClick={handleExportCsv}
            disabled={!canExport}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters & Presets */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-end lg:justify-between">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="report-start"
              className="block text-xs font-medium text-slate-600"
            >
              Start Date
            </label>
            <input
              id="report-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="report-end"
              className="block text-xs font-medium text-slate-600"
            >
              End Date
            </label>
            <input
              id="report-end"
              type="date"
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="report-property"
              className="block text-xs font-medium text-slate-600"
            >
              Property Scope
            </label>
            <select
              id="report-property"
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="ALL">All Properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'this_month', label: 'This Month' },
              { key: 'last_30', label: 'Last 30 Days' },
              { key: 'quarter', label: 'This Quarter' },
              { key: 'ytd', label: 'Year to Date' },
            ] as const
          ).map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {label}
            </button>
          ))}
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

      {loading && !report ? (
        <p className="text-sm text-slate-500">Generating report…</p>
      ) : report ? (
        <>
          {/* Financial KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Rent Collected
              </p>
              <p className="mt-1 text-xl font-bold text-emerald-700">
                {formatPhp(report.financialSummary.rentCollected)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {report.financialSummary.rentBilled <= 0
                  ? '— (no bills due in period)'
                  : report.financialSummary.rentCollected < 0
                    ? `Net reversals against ${formatPhp(report.financialSummary.rentBilled)} billed`
                    : report.financialSummary.rentCollected >
                        report.financialSummary.rentBilled
                      ? `${report.financialSummary.collectionRatePct.toFixed(1)}% collected (includes prior-period arrears)`
                      : `${report.financialSummary.collectionRatePct.toFixed(1)}% collected of ${formatPhp(report.financialSummary.rentBilled)} billed`}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Operating Expenses
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {formatPhp(report.financialSummary.totalExpenses)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Active expenses in selected period
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Net Income</p>
              <p
                className={[
                  'mt-1 text-xl font-bold',
                  report.financialSummary.netIncome >= 0
                    ? 'text-teal-700'
                    : 'text-rose-700',
                ].join(' ')}
              >
                {formatPhp(report.financialSummary.netIncome)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Collected rent minus expenses
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Live Outstanding Balance
              </p>
              <p className="mt-1 text-xl font-bold text-rose-700">
                {formatPhp(report.financialSummary.outstandingBalance)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Overdue: {formatPhp(report.financialSummary.overdueBalance)}
              </p>
            </div>
          </div>

          {/* Occupancy Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-teal-600" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Live Occupancy Snapshot
                </h2>
              </div>
              <span className="text-sm font-bold text-teal-700">
                {report.occupancySummary.occupancyRatePct.toFixed(1)}% (
                {report.occupancySummary.activeTenants} /{' '}
                {report.occupancySummary.totalCapacity} beds)
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-teal-600"
                style={{
                  width: `${Math.min(100, report.occupancySummary.occupancyRatePct)}%`,
                }}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                Total Active Rooms: {report.occupancySummary.totalRooms}
              </span>
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                Available: {report.occupancySummary.availableRooms}
              </span>
              <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-sky-700">
                Occupied: {report.occupancySummary.occupiedRooms}
              </span>
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-white">
                Full: {report.occupancySummary.fullRooms}
              </span>
              <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800">
                Maintenance: {report.occupancySummary.maintenanceRooms}
              </span>
            </div>
          </section>

          {/* Monthly Cashflow Trend */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-teal-600" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Monthly Cashflow
              </h2>
            </div>

            {report.monthlyTrend.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No cashflow activity in this range.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Month</th>
                      <th className="py-2 pr-4">Billed</th>
                      <th className="py-2 pr-4">Collected</th>
                      <th className="py-2 pr-4">Expenses</th>
                      <th className="py-2 pr-4">Net Income</th>
                      <th className="hidden py-2 md:table-cell">Visual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.monthlyTrend.map((m) => {
                      const colPct = Math.round(
                        (Math.max(0, m.rentCollected) / maxTrendVal) * 100,
                      );
                      const expPct = Math.round(
                        (Math.max(0, m.expenses) / maxTrendVal) * 100,
                      );
                      return (
                        <tr key={m.month}>
                          <td className="py-2.5 pr-4 font-semibold text-slate-900">
                            {m.month}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-700">
                            {formatPhp(m.rentBilled)}
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-emerald-700">
                            {formatPhp(m.rentCollected)}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-700">
                            {formatPhp(m.expenses)}
                          </td>
                          <td
                            className={[
                              'py-2.5 pr-4 font-semibold',
                              m.netIncome >= 0
                                ? 'text-teal-700'
                                : 'text-rose-700',
                            ].join(' ')}
                          >
                            {formatPhp(m.netIncome)}
                          </td>
                          <td className="hidden w-40 py-2.5 md:table-cell">
                            <div className="space-y-1">
                              <div className="h-1.5 rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${colPct}%` }}
                                />
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-amber-500"
                                  style={{ width: `${expPct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Expenses by Category */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-semibold text-slate-900">
                Expenses by Category
              </h2>
              {report.expensesByCategory.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No expenses recorded in this date range.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {report.expensesByCategory.map((cat) => (
                    <li
                      key={cat.category}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {cat.category}
                        </p>
                        <p className="text-xs text-slate-500">
                          {cat.count} {cat.count === 1 ? 'entry' : 'entries'}
                        </p>
                      </div>
                      <span className="font-semibold text-slate-900">
                        {formatPhp(cat.totalAmount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Outstanding Tenant Balances */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-semibold text-slate-900">
                Tenants with Outstanding Balances
              </h2>
              {report.outstandingTenants.length === 0 ? (
                <p className="mt-3 text-sm text-emerald-700">
                  All tenant rent bills are fully settled.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {report.outstandingTenants.map((t) => (
                    <li
                      key={t.tenantId}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">
                          {t.fullName}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {t.propertyName}
                          {t.roomNumber ? ` · Room ${t.roomNumber}` : ''} ·{' '}
                          {t.openBills} open ({t.overdueBills} overdue)
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-semibold text-rose-700">
                          {formatPhp(t.outstandingBalance)}
                        </span>
                        <Link
                          to={`/landlord/payments?tenant=${encodeURIComponent(t.tenantId)}`}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-slate-50"
                        >
                          Pay
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Property Breakdown */}
          {report.propertyBreakdown.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <Building2
                  className="h-5 w-5 text-teal-600"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-slate-900">
                  Property Performance
                </h2>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Property</th>
                      <th className="py-2 pr-4">Occupancy</th>
                      <th className="py-2 pr-4">Collected</th>
                      <th className="py-2 pr-4">Outstanding</th>
                      <th className="py-2 pr-4">Expenses</th>
                      <th className="py-2">Net Income</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.propertyBreakdown.map((p) => (
                      <tr key={p.propertyId}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">
                          {p.propertyName}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-700">
                          {p.activeTenants} / {p.totalCapacity}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-emerald-700">
                          {formatPhp(p.rentCollected)}
                        </td>
                        <td className="py-2.5 pr-4 text-rose-700">
                          {formatPhp(p.outstandingBalance)}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-700">
                          {formatPhp(p.expenses)}
                        </td>
                        <td
                          className={[
                            'py-2.5 font-semibold',
                            p.netIncome >= 0
                              ? 'text-teal-700'
                              : 'text-rose-700',
                          ].join(' ')}
                        >
                          {formatPhp(p.netIncome)}
                        </td>
                      </tr>
                    ))}
                    {propertyId === 'ALL' &&
                      (report.financialSummary.generalExpenses ?? 0) > 0 && (
                        <tr className="bg-slate-50/70">
                          <td className="py-2.5 pr-4 font-semibold text-slate-700">
                            Portfolio-wide / General
                          </td>
                          <td className="py-2.5 pr-4 text-slate-400">—</td>
                          <td className="py-2.5 pr-4 text-slate-400">—</td>
                          <td className="py-2.5 pr-4 text-slate-400">—</td>
                          <td className="py-2.5 pr-4 text-slate-700">
                            {formatPhp(
                              report.financialSummary.generalExpenses ?? 0,
                            )}
                          </td>
                          <td className="py-2.5 font-semibold text-rose-700">
                            {formatPhp(
                              -(report.financialSummary.generalExpenses ?? 0),
                            )}
                          </td>
                        </tr>
                      )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
