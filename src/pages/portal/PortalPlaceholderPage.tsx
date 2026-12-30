import { CalendarClock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface PortalPlaceholderPageProps {
  readonly title: string;
  readonly description: string;
  readonly upcomingPhase: string;
}

export function PortalPlaceholderPage({
  title,
  description,
  upcomingPhase,
}: PortalPlaceholderPageProps) {
  const { authContext } = useAuth();
  const landlord = authContext?.landlord;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 ring-1 ring-teal-600/15">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Authenticated &amp; Role-Isolated</span>
        </span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
          {title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          {description}
        </p>
        <p className="mt-4 text-xs font-medium text-slate-500">
          Full module functionality arrives in {upcomingPhase}.
        </p>
      </div>

      {landlord && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CalendarClock
                className="h-5 w-5 text-teal-600"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Subscription Status: {landlord.subscriptionStatus}
                </p>
                <p className="text-xs text-slate-500">
                  {landlord.subscriptionStatus === 'TRIAL'
                    ? landlord.subscriptionActive
                      ? `Free trial ends ${new Date(landlord.trialEndsAt).toLocaleDateString()}`
                      : `Free trial ended ${new Date(landlord.trialEndsAt).toLocaleDateString()}`
                    : landlord.subscriptionStatus === 'ACTIVE' &&
                        landlord.subscriptionActive
                      ? landlord.currentPeriodEndsAt
                        ? `Current period ends ${new Date(landlord.currentPeriodEndsAt).toLocaleDateString()}`
                        : 'Active subscription'
                      : landlord.subscriptionStatus === 'DISABLED'
                        ? 'Subscription disabled by administrator.'
                        : 'Subscription expired. Contact administrator to reactivate.'}
                </p>
              </div>
            </div>
            <span
              className={[
                'rounded-full px-3 py-1 text-xs font-semibold',
                landlord.subscriptionActive
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700',
              ].join(' ')}
            >
              {landlord.subscriptionActive ? 'Active Access' : 'Access Disabled'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
