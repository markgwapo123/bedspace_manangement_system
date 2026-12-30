import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getRoleHomePath, resolveRoleRedirectPath } from '../../lib/auth';
import { AccountStatusPage } from '../../pages/auth/AccountStatusPage';
import type { UserRole } from '../../types/database';

export function FullPageSpinner() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-slate-50 px-4"
    >
      <p className="text-sm font-medium text-slate-600">Loading workspace…</p>
    </div>
  );
}

export function AuthErrorScreen() {
  const { authError, refreshAuthContext, signOut } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await refreshAuthContext();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
          Unable to Load Account
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {authError ||
            'We could not verify your account status right now. Please try again.'}
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={retrying}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-60"
          >
            <RefreshCw
              className={['h-4 w-4', retrying ? 'animate-spin' : ''].join(' ')}
              aria-hidden="true"
            />
            <span>{retrying ? 'Retrying…' : 'Retry'}</span>
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </main>
  );
}

export function CompleteOnboardingCard() {
  const { completeLandlordOnboarding, pendingSignupIntent, signOut } = useAuth();
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (pendingSignupIntent === 'TENANT') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
            Tenant Activation Pending
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Your email is signed in, but your room invitation has not been
            linked yet. Open the one-time activation link sent by your landlord
            to finish activating your tenant portal.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!fullName.trim() || !businessName.trim()) {
      setError('Full name and boarding house name are required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await completeLandlordOnboarding({
      fullName,
      businessName,
      phone: phone || undefined,
    });
    if (result.error) {
      setError(result.error);
    }
    setSubmitting(false);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Complete Landlord Setup
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Finish setting up your boarding house profile to start your
          one-calendar-month free trial.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="onboard-full-name"
              className="block text-sm font-medium text-slate-700"
            >
              Full Name
            </label>
            <input
              id="onboard-full-name"
              type="text"
              required
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>
          <div>
            <label
              htmlFor="onboard-business-name"
              className="block text-sm font-medium text-slate-700"
            >
              Boarding House / Business Name
            </label>
            <input
              id="onboard-business-name"
              type="text"
              required
              maxLength={150}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>
          <div>
            <label
              htmlFor="onboard-phone"
              className="block text-sm font-medium text-slate-700"
            >
              Contact Number <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="onboard-phone"
              type="tel"
              maxLength={40}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
          </div>
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? 'Starting free trial…' : 'Complete Setup'}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

export function GuestOnlyRoute({ children }: { readonly children: ReactNode }) {
  const { status, authContext } = useAuth();
  const location = useLocation();
  const locationState = location.state as { from?: string } | null;

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'error') return <AuthErrorScreen />;
  if (status === 'needs_onboarding') return <CompleteOnboardingCard />;

  if (status === 'authenticated' && authContext) {
    const destination = resolveRoleRedirectPath(
      locationState?.from,
      authContext.user.role,
    );
    return <Navigate to={destination} replace />;
  }

  return <>{children}</>;
}

export function RequireRole({
  allowedRoles,
  children,
}: {
  readonly allowedRoles: readonly UserRole[];
  readonly children: ReactNode;
}) {
  const { status, authContext } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'error') return <AuthErrorScreen />;
  if (status === 'needs_onboarding') return <CompleteOnboardingCard />;

  if (status !== 'authenticated' || !authContext) {
    const requestedPath = `${location.pathname}${location.search}`;
    return <Navigate to="/login" state={{ from: requestedPath }} replace />;
  }

  if (authContext.user.accountStatus === 'SUSPENDED') {
    return <AccountStatusPage variant="suspended" />;
  }

  if (authContext.user.accountStatus === 'DISABLED') {
    return <AccountStatusPage variant="disabled" />;
  }

  if (!allowedRoles.includes(authContext.user.role)) {
    return <Navigate to={getRoleHomePath(authContext.user.role)} replace />;
  }

  return <>{children}</>;
}

export function RequireActiveLandlordSubscription({
  children,
}: {
  readonly children: ReactNode;
}) {
  const { authContext } = useAuth();

  if (
    authContext?.user.role === 'LANDLORD' &&
    (!authContext.landlord || !authContext.landlord.subscriptionActive)
  ) {
    return (
      <AccountStatusPage
        variant="subscription_expired"
        subscriptionStatus={authContext.landlord?.subscriptionStatus}
        trialEndsAt={authContext.landlord?.trialEndsAt}
        currentPeriodEndsAt={authContext.landlord?.currentPeriodEndsAt}
      />
    );
  }

  return <>{children}</>;
}
