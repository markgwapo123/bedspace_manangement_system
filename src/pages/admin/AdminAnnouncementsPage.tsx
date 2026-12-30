import { Megaphone, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  fetchAdminAnnouncements,
  toggleAnnouncementPublish,
} from '../../lib/admin';
import { toSafeErrorMessage } from '../../lib/errors';
import type { AdminAnnouncementRow } from '../../types/admin';
import type { UserRole } from '../../types/database';

export function AdminAnnouncementsPage() {
  const { authContext } = useAuth();
  const [rows, setRows] = useState<AdminAnnouncementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetRole, setTargetRole] = useState<'ALL' | UserRole>('ALL');
  const [publishNow, setPublishNow] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAnnouncements();
      if (reqIdRef.current !== id) return;
      setRows(res.data);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!authContext) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createAdminAnnouncement({
        title,
        body,
        targetRole: targetRole === 'ALL' ? null : targetRole,
        isPublished: publishNow,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setTitle('');
      setBody('');
      setTargetRole('ALL');
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (row: AdminAnnouncementRow) => {
    setBusyRowId(row.id);
    setError(null);
    try {
      const res = await toggleAnnouncementPublish(row.id, !row.isPublished);
      if (res.error) {
        setError(res.error);
        return;
      }
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyRowId(id);
    setConfirmDeleteId(null);
    setError(null);
    try {
      const res = await deleteAdminAnnouncement(id);
      if (res.error) {
        setError(res.error);
        return;
      }
      await refresh();
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Platform Announcements
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Broadcast notices to all users, landlords only, or tenants only.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-teal-600" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">
            New Announcement
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="ann-title"
              className="block text-sm font-medium text-slate-700"
            >
              Title
            </label>
            <input
              id="ann-title"
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="System maintenance window"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="ann-audience"
              className="block text-sm font-medium text-slate-700"
            >
              Audience
            </label>
            <select
              id="ann-audience"
              value={targetRole}
              onChange={(e) =>
                setTargetRole(e.target.value as 'ALL' | UserRole)
              }
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All Active Users</option>
              <option value="LANDLORD">Landlords Only</option>
              <option value="TENANT">Tenants Only</option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="ann-body"
            className="block text-sm font-medium text-slate-700"
          >
            Message
          </label>
          <textarea
            id="ann-body"
            rows={3}
            required
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={publishNow}
              onChange={(e) => setPublishNow(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600"
            />
            <span>Publish immediately</span>
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {submitting ? 'Creating…' : 'Create Announcement'}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {loading && rows.length === 0 ? (
          <p className="text-sm text-slate-500">Loading announcements…</p>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No announcements yet.
          </div>
        ) : (
          rows.map((row) => (
            <article
              key={row.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {row.title}
                    </h3>
                    <span
                      className={[
                        'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                        row.isPublished
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600',
                      ].join(' ')}
                    >
                      {row.isPublished ? 'Published' : 'Draft'}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                      {row.targetRole ?? 'ALL ROLES'}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-slate-600">
                    {row.body}
                  </p>
                  <p className="text-xs text-slate-400">
                    Created {new Date(row.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busyRowId === row.id}
                    onClick={() => void handleToggle(row)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {row.isPublished ? 'Unpublish' : 'Publish'}
                  </button>
                  {confirmDeleteId === row.id ? (
                    <>
                      <button
                        type="button"
                        disabled={busyRowId === row.id}
                        onClick={() => void handleDelete(row.id)}
                        className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyRowId === row.id}
                      onClick={() => setConfirmDeleteId(row.id)}
                      aria-label={`Delete ${row.title}`}
                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
