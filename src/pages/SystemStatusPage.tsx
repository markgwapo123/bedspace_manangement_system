import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toSafeErrorMessage } from '../lib/errors';
import {
  checkSystemHealth,
  type HealthState,
  type HealthStatus,
} from '../lib/health';

interface SystemStatusPageProps {
  readonly healthChecker?: () => Promise<HealthStatus>;
}

const STATUS_META: Record<
  HealthState,
  {
    readonly label: string;
    readonly badgeClass: string;
    readonly icon: typeof CheckCircle2;
  }
> = {
  healthy: {
    label: 'Healthy',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    icon: CheckCircle2,
  },
  unconfigured: {
    label: 'Not Configured',
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    icon: AlertTriangle,
  },
  misconfigured: {
    label: 'Configuration Blocked',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    icon: ShieldAlert,
  },
  unreachable: {
    label: 'Unreachable',
    badgeClass: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    icon: WifiOff,
  },
};

export function SystemStatusPage({
  healthChecker = checkSystemHealth,
}: SystemStatusPageProps) {
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  const runCheck = useCallback(async () => {
    const currentId = ++requestIdRef.current;
    setLoading(true);
    try {
      const result = await healthChecker();
      if (requestIdRef.current === currentId) {
        setStatus(result);
      }
    } catch (error) {
      if (requestIdRef.current === currentId) {
        setStatus({
          state: 'unreachable',
          message: toSafeErrorMessage(error),
          checkedAt: new Date().toISOString(),
        });
      }
    } finally {
      if (requestIdRef.current === currentId) {
        setLoading(false);
      }
    }
  }, [healthChecker]);

  useEffect(() => {
    void runCheck();
    return () => {
      requestIdRef.current += 1;
    };
  }, [runCheck]);

  const meta = status ? STATUS_META[status.state] : null;
  const StatusIcon = meta?.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            System Status
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Verifies browser environment safety and read-only connectivity to
            Supabase PostgreSQL.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 sm:self-auto"
        >
          <RefreshCw
            className={['h-4 w-4', loading ? 'animate-spin' : ''].join(' ')}
            aria-hidden="true"
          />
          <span>Re-check</span>
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        {loading && !status ? (
          <p className="text-sm text-slate-500">Checking Supabase connection…</p>
        ) : status && meta && StatusIcon ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <StatusIcon className="h-5 w-5 text-slate-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">
                  Supabase PostgreSQL Connectivity
                </h2>
              </div>
              <span
                className={[
                  'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1',
                  meta.badgeClass,
                ].join(' ')}
              >
                {meta.label}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-slate-700">
              {status.message}
            </p>

            <dl className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-slate-500">Service</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900">
                  {status.database ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Latency</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900">
                  {typeof status.latencyMs === 'number'
                    ? `${status.latencyMs} ms`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Last Checked
                </dt>
                <dd className="mt-1 truncate text-sm font-medium text-slate-700">
                  {new Date(status.checkedAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            {status.state === 'unconfigured' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
                <p className="font-semibold">Quick local setup</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-amber-900">
                  <li>
                    Copy <code className="rounded bg-amber-100 px-1">.env.example</code>{' '}
                    to <code className="rounded bg-amber-100 px-1">.env.local</code>{' '}
                    with your Supabase URL and public anon/publishable key.
                  </li>
                  <li>
                    Apply{' '}
                    <code className="rounded bg-amber-100 px-1 break-all">
                      supabase/migrations/20261230000001_phase1_foundation.sql
                    </code>{' '}
                    in your Supabase SQL Editor or via Supabase CLI.
                  </li>
                  <li>Restart Vite and click Re-check.</li>
                </ol>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
