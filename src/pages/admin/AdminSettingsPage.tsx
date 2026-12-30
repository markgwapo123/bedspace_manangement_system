import { ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { updateOwnUserProfile } from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';

export function AdminSettingsPage() {
  const { authContext, refreshAuthContext } = useAuth();
  const [fullName, setFullName] = useState(authContext?.user.fullName ?? '');
  const [phone, setPhone] = useState(authContext?.user.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setFullName(authContext?.user.fullName ?? '');
    setPhone(authContext?.user.phone ?? '');
  }, [authContext?.user.fullName, authContext?.user.phone]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!authContext) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await updateOwnUserProfile(authContext.user.id, {
        fullName,
        phone,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      await refreshAuthContext();
      setSaved(true);
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Admin Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your administrator profile details. Role and security controls
          are enforced at the database layer.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        {saved && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
          >
            Profile updated.
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="admin-email"
            className="block text-sm font-medium text-slate-700"
          >
            Email Address
          </label>
          <input
            id="admin-email"
            type="email"
            disabled
            value={authContext?.user.email ?? ''}
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>

        <div>
          <label
            htmlFor="admin-full-name"
            className="block text-sm font-medium text-slate-700"
          >
            Full Name
          </label>
          <input
            id="admin-full-name"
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
            htmlFor="admin-phone"
            className="block text-sm font-medium text-slate-700"
          >
            Contact Number
          </label>
          <input
            id="admin-phone"
            type="tel"
            maxLength={40}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save Changes'}
        </button>
      </form>

      <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <ShieldCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-teal-600"
            aria-hidden="true"
          />
          <div className="text-sm text-slate-600">
            <p className="font-semibold text-slate-900">
              Zero-Leak Admin Governance
            </p>
            <p className="mt-1">
              Super Admin accounts cannot be created via public sign-up and
              cannot suspend or disable themselves. All subscription and account
              changes are written to immutable audit logs.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
