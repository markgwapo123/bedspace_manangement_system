import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import { validatePasswordChange } from '../../lib/landlord';
import {
  acceptInvitationForSignedInUser,
  activateExistingTenantAccount,
  activateNewTenantAccount,
  getSignedInSessionEmail,
  previewTenantInvitation,
} from '../../lib/tenants';
import type { InvitationPreviewResult } from '../../types/tenant';

interface ActivateTenantPageProps {
  readonly previewInvitation?: (
    token: string,
  ) => Promise<{ data: InvitationPreviewResult; error: string | null }>;
  readonly onActivateNewAccount?: (params: {
    readonly token: string;
    readonly email: string;
    readonly password: string;
  }) => Promise<{ needsEmailConfirmation: boolean; error: string | null }>;
  readonly onActivateExistingAccount?: (params: {
    readonly token: string;
    readonly email: string;
    readonly password: string;
  }) => Promise<{ error: string | null }>;
  readonly onAcceptSignedIn?: (
    token: string,
  ) => Promise<{ error: string | null }>;
  readonly getSignedInEmail?: () => Promise<string | null>;
}

const PENDING_TOKEN_KEY = 'boardmate_pending_invite_token';

function readStoredToken(): string {
  try {
    return sessionStorage.getItem(PENDING_TOKEN_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeStoredToken(value: string): void {
  try {
    if (value) sessionStorage.setItem(PENDING_TOKEN_KEY, value);
    else sessionStorage.removeItem(PENDING_TOKEN_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function ActivateTenantPage({
  previewInvitation = previewTenantInvitation,
  onActivateNewAccount = activateNewTenantAccount,
  onActivateExistingAccount = activateExistingTenantAccount,
  onAcceptSignedIn = acceptInvitationForSignedInUser,
  getSignedInEmail = getSignedInSessionEmail,
}: ActivateTenantPageProps) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { status, authContext, signOut, refreshAuthContext } = useAuth();

  const urlToken = (searchParams.get('token') ?? '').trim();
  const [token, setToken] = useState<string>(() => urlToken || readStoredToken());

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<InvitationPreviewResult>({
    valid: false,
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  const reqIdRef = useRef(0);

  useEffect(() => {
    if (urlToken) {
      setToken(urlToken);
      writeStoredToken(urlToken);
      if (
        typeof window !== 'undefined' &&
        window.location.search.includes('token=')
      ) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  }, [urlToken]);

  const loadPreview = useCallback(async () => {
    const id = ++reqIdRef.current;
    if (!token) {
      setPreview({ valid: false });
      setLoadError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const res = await previewInvitation(token);
      if (reqIdRef.current !== id) return;
      if (res.error) {
        setLoadError(res.error);
        setPreview({ valid: false });
      } else {
        setPreview(res.data);
        if (!res.data.valid) {
          writeStoredToken('');
        }
      }
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setLoadError(toSafeErrorMessage(err));
      setPreview({ valid: false });
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [token, previewInvitation]);

  useEffect(() => {
    void loadPreview();
    return () => {
      reqIdRef.current += 1;
    };
  }, [loadPreview]);

  useEffect(() => {
    let active = true;
    if (status === 'authenticated' && authContext?.user.email) {
      setSignedInEmail(authContext.user.email);
      return () => {
        active = false;
      };
    }
    if (status === 'needs_onboarding' || status === 'error') {
      void getSignedInEmail().then((email) => {
        if (active) setSignedInEmail(email);
      });
      return () => {
        active = false;
      };
    }
    setSignedInEmail(null);
    return () => {
      active = false;
    };
  }, [status, authContext, getSignedInEmail]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!preview.valid) return;
    setSubmitError(null);

    if (mode === 'new') {
      const pwdErr = validatePasswordChange(password, confirmPassword);
      if (pwdErr) {
        setSubmitError(pwdErr);
        return;
      }
    } else if (!password) {
      setSubmitError('Enter your password to sign in.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'new') {
        const res = await onActivateNewAccount({
          token,
          email: preview.email,
          password,
        });
        if (res.error) {
          setSubmitError(res.error);
          return;
        }
        if (res.needsEmailConfirmation) {
          setNeedsConfirmation(true);
          return;
        }
      } else {
        const res = await onActivateExistingAccount({
          token,
          email: preview.email,
          password,
        });
        if (res.error) {
          setSubmitError(res.error);
          return;
        }
      }

      writeStoredToken('');
      await refreshAuthContext();
      navigate('/tenant', { replace: true });
    } catch (err) {
      setSubmitError(toSafeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptSignedIn = async () => {
    if (!preview.valid) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await onAcceptSignedIn(token);
      if (res.error) {
        setSubmitError(res.error);
        return;
      }
      writeStoredToken('');
      await refreshAuthContext();
      navigate('/tenant', { replace: true });
    } catch (err) {
      setSubmitError(toSafeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOutFirst = async () => {
    setSubmitError(null);
    await signOut();
    setSignedInEmail(null);
  };

  return (
    <main className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
            <Building2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
            Tenant Account Activation
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Secure one-time onboarding for BoardMate tenants.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          {loading || status === 'loading' ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center py-8 text-center"
            >
              <Loader2
                className="h-7 w-7 animate-spin text-teal-600"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm text-slate-600">
                Verifying your invitation link…
              </p>
            </div>
          ) : loadError ? (
            <div className="space-y-4 text-center">
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {loadError}
              </div>
              <button
                type="button"
                onClick={() => void loadPreview()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Try Again
              </button>
            </div>
          ) : !preview.valid ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Invitation Unavailable
              </h2>
              <p className="text-sm text-slate-600">
                This activation link is invalid, expired, revoked, or has
                already been used. Contact your landlord to request a new
                invitation link.
              </p>
              <div className="pt-2">
                <Link
                  to="/login"
                  className="inline-flex rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Go to Sign In
                </Link>
              </div>
            </div>
          ) : needsConfirmation ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <MailCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Confirm Your Email
              </h2>
              <p className="text-sm text-slate-600">
                We sent a verification email to{' '}
                <strong>{preview.email}</strong>. Open that email and click the
                confirmation link to complete your tenant activation.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-4 text-sm">
                <p className="font-semibold text-slate-900">
                  {preview.propertyName}
                </p>
                <p className="mt-0.5 text-slate-700">
                  Room {preview.roomNumber} · Invited for{' '}
                  <span className="font-medium">{preview.tenantName}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Expires {new Date(preview.expiresAt).toLocaleString()}
                </p>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
                >
                  {submitError}
                </div>
              )}

              {signedInEmail ? (
                signedInEmail.toLowerCase() === preview.email.toLowerCase() ? (
                  status === 'authenticated' &&
                  authContext &&
                  (authContext.user.role !== 'TENANT' ||
                    authContext.user.accountStatus !== 'ACTIVE') ? (
                    <div className="space-y-4">
                      <div
                        role="alert"
                        className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
                      >
                        The signed-in account (<strong>{signedInEmail}</strong>)
                        cannot accept a tenant invitation because it belongs to
                        a non-tenant or inactive account.
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSignOutFirst()}
                        className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          Signed in as <strong>{signedInEmail}</strong>. Click
                          below to link this room to your tenant portal.
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleAcceptSignedIn()}
                        className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-teal-700 disabled:opacity-60"
                      >
                        {submitting ? 'Activating…' : 'Complete Activation'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSignOutFirst()}
                        className="w-full rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                      >
                        Sign out
                      </button>
                    </div>
                  )
                ) : (
                  <div className="space-y-4">
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
                    >
                      You are currently signed in as{' '}
                      <strong>{signedInEmail}</strong>, but this invitation is
                      for <strong>{preview.email}</strong>. Sign out first to
                      activate this account.
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOutFirst()}
                      className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      Sign Out and Continue
                    </button>
                  </div>
                )
              ) : (
                <form
                  onSubmit={(e) => void handleSubmit(e)}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="activate-email"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Invited Email
                    </label>
                    <input
                      id="activate-email"
                      type="email"
                      readOnly
                      value={preview.email}
                      className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="activate-password"
                      className="block text-sm font-medium text-slate-700"
                    >
                      {mode === 'new' ? 'Create Password' : 'Password'}
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="activate-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={
                          mode === 'new' ? 'new-password' : 'current-password'
                        }
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="block w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {mode === 'new' && (
                      <p className="mt-1 text-xs text-slate-500">
                        Use at least 8 characters.
                      </p>
                    )}
                  </div>

                  {mode === 'new' && (
                    <div>
                      <label
                        htmlFor="activate-confirm-password"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="activate-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-60"
                  >
                    {submitting
                      ? 'Activating…'
                      : mode === 'new'
                        ? 'Activate Account'
                        : 'Sign In & Accept Invitation'}
                  </button>

                  <div className="border-t border-slate-100 pt-4 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setMode((m) => (m === 'new' ? 'existing' : 'new'));
                        setSubmitError(null);
                      }}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                    >
                      {mode === 'new'
                        ? 'Already have a BoardMate account? Sign in to accept'
                        : 'Need to create a new password instead?'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-500">
          <Link to="/login" className="underline hover:text-slate-700">
            Back to Sign In
          </Link>
        </p>
      </div>
    </main>
  );
}
