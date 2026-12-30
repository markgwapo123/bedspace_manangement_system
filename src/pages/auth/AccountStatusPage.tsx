import { LogOut, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { SubscriptionStatus } from '../../types/database';

interface AccountStatusPageProps {
  readonly variant: 'suspended' | 'disabled' | 'subscription_expired';
  readonly subscriptionStatus?: SubscriptionStatus | null;
  readonly trialEndsAt?: string | null;
  readonly currentPeriodEndsAt?: string | null;
}

export function AccountStatusPage({
  variant,
  subscriptionStatus,
  trialEndsAt,
  currentPeriodEndsAt,
}: AccountStatusPageProps) {
  const { signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const heading =
    variant === 'subscription_expired'
      ? subscriptionStatus === 'DISABLED'
        ? 'Subscription Disabled'
        : 'Subscription Expired'
      : variant === 'suspended'
        ? 'Account Suspended'
        : 'Account Disabled';

  const body =
    variant === 'subscription_expired'
      ? 'Your free trial or paid subscription is no longer active. All your properties, rooms, tenants, bills, payments, and expenses remain safely stored and intact. Contact the BoardMate administrator to activate or reactivate your subscription.'
      : 'Your account is currently restricted and cannot access BoardMate workspaces. Please contact the administrator if you believe this is a mistake.';

  const expiryDetail =
    variant === 'subscription_expired'
      ? subscriptionStatus === 'DISABLED'
        ? 'Disabled by administrator.'
        : currentPeriodEndsAt
          ? `Subscription ended: ${new Date(currentPeriodEndsAt).toLocaleDateString()}`
          : trialEndsAt
            ? `Trial ended: ${new Date(trialEndsAt).toLocaleDateString()}`
            : null
      : null;

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const Container = variant === 'subscription_expired' ? 'div' : 'main';

  return (
    <Container className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
          {heading}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
        {expiryDetail && (
          <p className="mt-3 text-xs text-slate-500">{expiryDetail}</p>
        )}
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          {variant === 'subscription_expired' && (
            <Link
              to="/landlord/subscription"
              className="inline-flex items-center justify-center rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
            >
              View Subscription Details
            </Link>
          )}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </div>
    </Container>
  );
}
