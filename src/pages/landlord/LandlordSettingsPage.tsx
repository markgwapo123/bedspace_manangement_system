import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { updateOwnUserProfile } from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  COMMON_TIMEZONES,
  changeOwnPassword,
  fetchOwnLandlordProfile,
  updateOwnLandlordProfile,
} from '../../lib/landlord';

export function LandlordSettingsPage() {
  const { authContext, refreshAuthContext } = useAuth();

  // Personal profile state
  const [fullName, setFullName] = useState(authContext?.user.fullName ?? '');
  const [personalPhone, setPersonalPhone] = useState(
    authContext?.user.phone ?? '',
  );
  const [personalSaving, setPersonalSaving] = useState(false);
  const [personalNotice, setPersonalNotice] = useState<string | null>(null);
  const [personalError, setPersonalError] = useState<string | null>(null);

  // Business profile state
  const [businessName, setBusinessName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address, setAddress] = useState('');
  const [timezone, setTimezone] = useState('Asia/Manila');
  const [businessLoading, setBusinessLoading] = useState(true);
  const [businessLoaded, setBusinessLoaded] = useState(false);
  const [businessSaving, setBusinessSaving] = useState(false);
  const [businessNotice, setBusinessNotice] = useState<string | null>(null);
  const [businessError, setBusinessError] = useState<string | null>(null);

  // Password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwNotice, setPwNotice] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    setFullName(authContext?.user.fullName ?? '');
    setPersonalPhone(authContext?.user.phone ?? '');
  }, [authContext?.user.fullName, authContext?.user.phone]);

  const loadBusinessProfile = useCallback(async () => {
    setBusinessLoading(true);
    setBusinessError(null);
    try {
      const res = await fetchOwnLandlordProfile();
      if (!mountedRef.current) return;
      if (res.error) {
        setBusinessError(res.error);
        setBusinessLoaded(false);
        return;
      }
      if (res.data) {
        setBusinessName(res.data.businessName);
        setContactEmail(res.data.contactEmail ?? '');
        setContactPhone(res.data.contactPhone ?? '');
        setAddress(res.data.address ?? '');
        setTimezone(res.data.timezone || 'Asia/Manila');
        setBusinessLoaded(true);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setBusinessError(toSafeErrorMessage(err));
      setBusinessLoaded(false);
    } finally {
      if (mountedRef.current) setBusinessLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadBusinessProfile();
    return () => {
      mountedRef.current = false;
    };
  }, [loadBusinessProfile]);

  const trimmedTz = timezone.trim();
  const timezoneOptions =
    !trimmedTz ||
    COMMON_TIMEZONES.includes(trimmedTz as (typeof COMMON_TIMEZONES)[number])
      ? COMMON_TIMEZONES
      : [trimmedTz, ...COMMON_TIMEZONES];

  const handleSavePersonal = async (e: FormEvent) => {
    e.preventDefault();
    if (!authContext) return;
    setPersonalSaving(true);
    setPersonalError(null);
    setPersonalNotice(null);
    try {
      const res = await updateOwnUserProfile(authContext.user.id, {
        fullName,
        phone: personalPhone,
      });
      if (res.error) {
        setPersonalError(res.error);
        return;
      }
      await refreshAuthContext();
      setPersonalNotice('Personal profile updated.');
    } catch (err) {
      setPersonalError(toSafeErrorMessage(err));
    } finally {
      setPersonalSaving(false);
    }
  };

  const handleSaveBusiness = async (e: FormEvent) => {
    e.preventDefault();
    setBusinessSaving(true);
    setBusinessError(null);
    setBusinessNotice(null);
    try {
      const res = await updateOwnLandlordProfile({
        businessName,
        contactEmail,
        contactPhone,
        address,
        timezone,
      });
      if (res.error) {
        setBusinessError(res.error);
        return;
      }
      await refreshAuthContext();
      setBusinessNotice('Business profile and timezone updated.');
    } catch (err) {
      setBusinessError(toSafeErrorMessage(err));
    } finally {
      setBusinessSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    setPwError(null);
    setPwNotice(null);
    try {
      const res = await changeOwnPassword(newPassword, confirmPassword);
      if (res.error) {
        setPwError(res.error);
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setPwNotice('Password updated successfully.');
    } catch (err) {
      setPwError(toSafeErrorMessage(err));
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Landlord Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your business profile, billing timezone, personal contact
          details, and password.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Business Profile */}
        <form
          onSubmit={(e) => void handleSaveBusiness(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Business Profile
          </h2>
          {businessNotice && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
            >
              {businessNotice}
            </div>
          )}
          {businessError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
            >
              {businessError}
            </div>
          )}

          {businessLoading ? (
            <p className="text-sm text-slate-500">Loading business profile…</p>
          ) : !businessLoaded ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                Could not load your current business profile. Retry before
                making changes so existing details are not overwritten.
              </p>
              <button
                type="button"
                onClick={() => void loadBusinessProfile()}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Retry Load
              </button>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="biz-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Boarding House / Business Name
                </label>
                <input
                  id="biz-name"
                  type="text"
                  required
                  maxLength={150}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="biz-email"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Business Email
                  </label>
                  <input
                    id="biz-email"
                    type="email"
                    maxLength={254}
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="biz-phone"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Business Phone
                  </label>
                  <input
                    id="biz-phone"
                    type="tel"
                    maxLength={40}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="biz-address"
                  className="block text-sm font-medium text-slate-700"
                >
                  Business Address
                </label>
                <input
                  id="biz-address"
                  type="text"
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="biz-timezone"
                  className="block text-sm font-medium text-slate-700"
                >
                  Timezone (used for rent due dates &amp; reminders)
                </label>
                <select
                  id="biz-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={businessSaving}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {businessSaving ? 'Saving…' : 'Save Business Profile'}
              </button>
            </>
          )}
        </form>

        <div className="space-y-6">
          {/* Personal Account */}
          <form
            onSubmit={(e) => void handleSavePersonal(e)}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Personal Details
            </h2>
            {personalNotice && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              >
                {personalNotice}
              </div>
            )}
            {personalError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {personalError}
              </div>
            )}

            <div>
              <label
                htmlFor="landlord-email"
                className="block text-sm font-medium text-slate-700"
              >
                Login Email
              </label>
              <input
                id="landlord-email"
                type="email"
                disabled
                value={authContext?.user.email ?? ''}
                className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="landlord-full-name"
                className="block text-sm font-medium text-slate-700"
              >
                Full Name
              </label>
              <input
                id="landlord-full-name"
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="landlord-phone"
                className="block text-sm font-medium text-slate-700"
              >
                Personal Phone
              </label>
              <input
                id="landlord-phone"
                type="tel"
                maxLength={40}
                value={personalPhone}
                onChange={(e) => setPersonalPhone(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={personalSaving}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {personalSaving ? 'Saving…' : 'Save Personal Details'}
            </button>
          </form>

          {/* Change Password */}
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Change Password
            </h2>
            {pwNotice && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              >
                {pwNotice}
              </div>
            )}
            {pwError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {pwError}
              </div>
            )}

            <div>
              <label
                htmlFor="new-password"
                className="block text-sm font-medium text-slate-700"
              >
                New Password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="confirm-new-password"
                className="block text-sm font-medium text-slate-700"
              >
                Confirm New Password
              </label>
              <input
                id="confirm-new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={pwSaving}
              className="rounded-lg border border-slate-200 bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {pwSaving ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
