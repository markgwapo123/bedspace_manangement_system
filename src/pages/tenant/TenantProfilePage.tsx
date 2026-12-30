import { Eye, EyeOff, KeyRound, RefreshCw, UserCircle } from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { AuthContext } from '../../contexts/AuthContext';
import { toSafeErrorMessage } from '../../lib/errors';
import { changeOwnPassword } from '../../lib/landlord';
import {
  fetchTenantOverview,
  updateTenantProfile,
} from '../../lib/tenantPortal';
import type {
  TenantOverviewData,
  TenantProfileUpdateInput,
} from '../../types/tenantPortal';

interface TenantProfilePageProps {
  readonly loadOverview?: () => Promise<{
    data: TenantOverviewData | null;
    error: string | null;
  }>;
  readonly onUpdateProfile?: (
    input: TenantProfileUpdateInput,
  ) => Promise<{ error: string | null }>;
  readonly onChangePassword?: (
    newPassword: string,
    confirmPassword: string,
  ) => Promise<{ error: string | null }>;
}

export function TenantProfilePage({
  loadOverview = fetchTenantOverview,
  onUpdateProfile = updateTenantProfile,
  onChangePassword = changeOwnPassword,
}: TenantProfilePageProps) {
  const auth = useContext(AuthContext);
  const [overview, setOverview] = useState<TenantOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await loadOverview();
      if (reqIdRef.current !== id) return;
      if (res.data) {
        setOverview(res.data);
        const tenancy = res.data.activeTenancy;
        setPhone(tenancy ? (tenancy.phone ?? '') : (res.data.profile.phone ?? ''));
        setAddress(tenancy?.address ?? '');
        setEmergencyContact(tenancy?.emergencyContact ?? '');
      }
      setLoadError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setLoadError(toSafeErrorMessage(err));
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

  const isReadOnly =
    !overview?.activeTenancy ||
    !overview.activeTenancy.landlordSubscriptionActive;

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setSavingProfile(true);
    setProfileError(null);
    setProfileNotice(null);
    try {
      const res = await onUpdateProfile({
        phone,
        address,
        emergencyContact,
      });
      if (res.error) {
        setProfileError(res.error);
        return;
      }
      setProfileNotice('Contact details updated.');
      await Promise.all([refresh(), auth?.refreshAuthContext()]);
    } catch (err) {
      setProfileError(toSafeErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    setPasswordError(null);
    setPasswordNotice(null);
    try {
      const res = await onChangePassword(newPassword, confirmPassword);
      if (res.error) {
        setPasswordError(res.error);
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice('Password updated successfully.');
    } catch (err) {
      setPasswordError(toSafeErrorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            My Profile
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review your account details, update permitted contact information,
            and manage your password.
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

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {loadError}
        </div>
      )}

      {loading && !overview ? (
        <p className="text-sm text-slate-500">Loading your profile…</p>
      ) : overview ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Contact Details Form */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <UserCircle
                className="h-5 w-5 text-teal-600"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-slate-900">
                Personal & Contact Information
              </h2>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Full Name</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {overview.profile.fullName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Email Address</dt>
                <dd className="mt-0.5 truncate font-medium text-slate-700">
                  {overview.profile.email}
                </dd>
              </div>
            </dl>

            {isReadOnly && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
              >
                Your profile contact details are currently in read-only mode
                because you do not have an active tenancy under an active
                landlord subscription.
              </div>
            )}

            {profileNotice && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
              >
                {profileNotice}
              </div>
            )}

            {profileError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {profileError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleProfileSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="tenant-profile-phone"
                  className="block text-sm font-medium text-slate-700"
                >
                  Phone Number
                </label>
                <input
                  id="tenant-profile-phone"
                  type="tel"
                  maxLength={40}
                  disabled={isReadOnly || savingProfile}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="tenant-profile-address"
                  className="block text-sm font-medium text-slate-700"
                >
                  Home Address
                </label>
                <input
                  id="tenant-profile-address"
                  type="text"
                  maxLength={300}
                  disabled={isReadOnly || savingProfile}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="tenant-profile-emergency"
                  className="block text-sm font-medium text-slate-700"
                >
                  Emergency Contact
                </label>
                <input
                  id="tenant-profile-emergency"
                  type="text"
                  maxLength={200}
                  disabled={isReadOnly || savingProfile}
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Name & phone number"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>

              <button
                type="submit"
                disabled={isReadOnly || savingProfile}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {savingProfile ? 'Saving…' : 'Save Contact Details'}
              </button>
            </form>
          </section>

          {/* Change Password Form */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <KeyRound
                className="h-5 w-5 text-teal-600"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-slate-900">
                Change Password
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Your password is private—only you can change it.
            </p>

            {passwordNotice && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
              >
                {passwordNotice}
              </div>
            )}

            {passwordError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {passwordError}
              </div>
            )}

            <form
              onSubmit={(e) => void handlePasswordSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="tenant-new-password"
                  className="block text-sm font-medium text-slate-700"
                >
                  New Password
                </label>
                <div className="relative mt-1">
                  <input
                    id="tenant-new-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                    disabled={savingPassword}
                    aria-describedby="tenant-password-hint"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="block w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 text-sm disabled:bg-slate-50"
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
                <p
                  id="tenant-password-hint"
                  className="mt-1 text-xs text-slate-500"
                >
                  Use at least 8 characters.
                </p>
              </div>

              <div>
                <label
                  htmlFor="tenant-confirm-password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Confirm New Password
                </label>
                <input
                  id="tenant-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  disabled={savingPassword}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>

              <button
                type="submit"
                disabled={savingPassword}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {savingPassword ? 'Updating…' : 'Update Password'}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
