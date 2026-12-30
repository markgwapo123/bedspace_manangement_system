import {
  Ban,
  ExternalLink,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { AuthContext } from '../../contexts/AuthContext';
import { useModalFocus } from '../../hooks/useModalFocus';
import { toSafeErrorMessage } from '../../lib/errors';
import {
  COMMON_EXPENSE_CATEGORIES,
  createSignedReceiptUrl,
  fetchLandlordExpenses,
  isSafeHttpUrl,
  saveLandlordExpense,
  uploadExpenseReceipt,
  validateExpenseInput,
  validateReceiptFile,
  voidLandlordExpense,
} from '../../lib/expensesReports';
import { fetchLandlordProperties } from '../../lib/properties';
import type {
  ExpenseFormInput,
  LandlordExpenseRow,
} from '../../types/expensesReports';
import type { PropertySummaryRow } from '../../types/property';

interface ExpensesPageData {
  readonly properties: PropertySummaryRow[];
  readonly expenses: LandlordExpenseRow[];
  readonly error: string | null;
  readonly propertiesOk?: boolean;
  readonly expensesOk?: boolean;
}

interface LandlordExpensesPageProps {
  readonly loadData?: (includeVoid: boolean) => Promise<ExpensesPageData>;
  readonly onSaveExpense?: (
    input: ExpenseFormInput,
  ) => Promise<{ error: string | null }>;
  readonly onVoidExpense?: (
    expenseId: string,
    reason?: string,
  ) => Promise<{ error: string | null }>;
  readonly onUploadReceipt?: (
    landlordId: string,
    file: File,
  ) => Promise<{ path: string | null; error: string | null }>;
  readonly onOpenReceipt?: (
    path: string,
  ) => Promise<{ url: string | null; error: string | null }>;
}

async function defaultLoadData(includeVoid: boolean): Promise<ExpensesPageData> {
  const [propRes, expRes] = await Promise.all([
    fetchLandlordProperties(),
    fetchLandlordExpenses({ includeVoid }),
  ]);
  return {
    properties: propRes.data,
    expenses: expRes.data,
    error: propRes.error || expRes.error,
    propertiesOk: !propRes.error,
    expensesOk: !expRes.error,
  };
}

function formatPhp(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 2,
  }).format(amount);
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function LandlordExpensesPage({
  loadData = defaultLoadData,
  onSaveExpense = saveLandlordExpense,
  onVoidExpense = voidLandlordExpense,
  onUploadReceipt = uploadExpenseReceipt,
  onOpenReceipt = createSignedReceiptUrl,
}: LandlordExpensesPageProps) {
  const auth = useContext(AuthContext);
  const landlordId = auth?.authContext?.landlord?.id ?? null;

  const [properties, setProperties] = useState<PropertySummaryRow[]>([]);
  const [expenses, setExpenses] = useState<LandlordExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [propertyFilter, setPropertyFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [includeVoid, setIncludeVoid] = useState(false);
  const [query, setQuery] = useState('');

  // Create / Edit Expense modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] =
    useState<LandlordExpenseRow | null>(null);
  const [propertyId, setPropertyId] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(getTodayIsoDate());
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Void modal
  const [voidTarget, setVoidTarget] = useState<LandlordExpenseRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  const [openingReceiptId, setOpeningReceiptId] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const formModalRef = useRef<HTMLDivElement>(null);
  const voidModalRef = useRef<HTMLDivElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const closeFormModal = useCallback(() => setModalOpen(false), []);
  const closeVoidModal = useCallback(() => setVoidTarget(null), []);
  useModalFocus(modalOpen, formModalRef, closeFormModal, !saving);
  useModalFocus(Boolean(voidTarget), voidModalRef, closeVoidModal, !voiding);

  const refresh = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadData(includeVoid);
      if (reqIdRef.current !== id) return;
      if (res.propertiesOk ?? !res.error) setProperties(res.properties);
      if (res.expensesOk ?? !res.error) setExpenses(res.expenses);
      setError(res.error);
    } catch (err) {
      if (reqIdRef.current !== id) return;
      setError(toSafeErrorMessage(err));
    } finally {
      if (reqIdRef.current === id) setLoading(false);
    }
  }, [loadData, includeVoid]);

  useEffect(() => {
    void refresh();
    return () => {
      reqIdRef.current += 1;
    };
  }, [refresh]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of expenses) {
      const key = e.category.trim().toLowerCase();
      if (!map.has(key)) map.set(key, e.category.trim());
    }
    return Array.from(map.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [expenses]);

  const effectiveCategoryFilter = useMemo(() => {
    if (categoryFilter === 'ALL') return 'ALL';
    return categories.some((c) => c.key === categoryFilter)
      ? categoryFilter
      : 'ALL';
  }, [categoryFilter, categories]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((e) => {
      if (propertyFilter === 'GENERAL' && e.propertyId !== null) return false;
      if (
        propertyFilter !== 'ALL' &&
        propertyFilter !== 'GENERAL' &&
        e.propertyId !== propertyFilter
      ) {
        return false;
      }
      if (
        effectiveCategoryFilter !== 'ALL' &&
        e.category.trim().toLowerCase() !== effectiveCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        (e.propertyName ?? 'portfolio-wide').toLowerCase().includes(q) ||
        e.expenseDate.includes(q)
      );
    });
  }, [expenses, propertyFilter, effectiveCategoryFilter, query]);

  const stats = useMemo(() => {
    let totalCents = 0;
    let activeCount = 0;
    const catTotals = new Map<string, { label: string; cents: number }>();
    for (const e of filtered) {
      if (e.isVoid) continue;
      const cents = Math.round(e.amount * 100);
      totalCents += cents;
      activeCount += 1;
      const key = e.category.trim().toLowerCase();
      const prev = catTotals.get(key);
      catTotals.set(key, {
        label: prev?.label ?? e.category.trim(),
        cents: (prev?.cents ?? 0) + cents,
      });
    }
    let topCategory = '—';
    let topCents = 0;
    for (const entry of catTotals.values()) {
      if (entry.cents > topCents) {
        topCents = entry.cents;
        topCategory = entry.label;
      }
    }
    return {
      totalAmount: totalCents / 100,
      activeCount,
      topCategory,
    };
  }, [filtered]);

  const openCreateModal = () => {
    setEditingExpense(null);
    setPropertyId(
      propertyFilter !== 'ALL' && propertyFilter !== 'GENERAL'
        ? propertyFilter
        : '',
    );
    setCategory('');
    setDescription('');
    setAmount('');
    setExpenseDate(getTodayIsoDate());
    setReceiptPath(null);
    setPendingFile(null);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (row: LandlordExpenseRow) => {
    setEditingExpense(row);
    setPropertyId(row.propertyId ?? '');
    setCategory(row.category);
    setDescription(row.description);
    setAmount(String(row.amount));
    setExpenseDate(row.expenseDate);
    setReceiptPath(row.receiptPath);
    setPendingFile(null);
    setModalError(null);
    setModalOpen(true);
  };

  const handleReceiptChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setPendingFile(null);
      return;
    }
    const err = validateReceiptFile(file);
    if (err) {
      setModalError(err);
      setPendingFile(null);
      e.target.value = '';
      return;
    }
    setModalError(null);
    setPendingFile(file);
  };

  const handleClearReceipt = () => {
    setReceiptPath(null);
    setPendingFile(null);
    if (receiptInputRef.current) {
      receiptInputRef.current.value = '';
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setNotice(null);

    const parsedAmount = Number(amount.trim());
    const validationErr = validateExpenseInput({
      id: editingExpense?.id ?? null,
      propertyId: propertyId || null,
      category,
      description,
      amount: parsedAmount,
      expenseDate,
      receiptPath,
    });
    if (validationErr) {
      setModalError(validationErr);
      return;
    }

    setSaving(true);
    try {
      let nextReceiptPath = receiptPath;
      if (pendingFile) {
        if (!landlordId) {
          setModalError('Unable to determine landlord folder for receipt upload.');
          return;
        }
        const uploadRes = await onUploadReceipt(landlordId, pendingFile);
        if (uploadRes.error || !uploadRes.path) {
          setModalError(uploadRes.error ?? 'Failed to upload receipt file.');
          return;
        }
        nextReceiptPath = uploadRes.path;
        setReceiptPath(uploadRes.path);
        setPendingFile(null);
        if (receiptInputRef.current) receiptInputRef.current.value = '';
      }

      const res = await onSaveExpense({
        id: editingExpense?.id ?? null,
        propertyId: propertyId || null,
        category,
        description,
        amount: parsedAmount,
        expenseDate,
        receiptPath: nextReceiptPath,
      });

      if (res.error) {
        setModalError(res.error);
        return;
      }
      setModalOpen(false);
      setNotice(editingExpense ? 'Expense updated.' : 'Expense recorded.');
      await refresh();
    } catch (err) {
      setModalError(toSafeErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleVoidSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setVoiding(true);
    setVoidError(null);
    setNotice(null);
    try {
      const res = await onVoidExpense(voidTarget.id, voidReason);
      if (res.error) {
        setVoidError(res.error);
        return;
      }
      setVoidTarget(null);
      setNotice('Expense marked as void. Financial audit record preserved.');
      await refresh();
    } catch (err) {
      setVoidError(toSafeErrorMessage(err));
    } finally {
      setVoiding(false);
    }
  };

  const handleOpenReceipt = async (row: LandlordExpenseRow) => {
    if (!row.receiptPath) return;
    setOpeningReceiptId(row.id);
    setError(null);
    try {
      const res = await onOpenReceipt(row.receiptPath);
      if (res.error || !res.url || !isSafeHttpUrl(res.url)) {
        setError(res.error ?? 'Unable to open receipt.');
        return;
      }
      const popup = window.open(res.url, '_blank', 'noopener,noreferrer');
      if (!popup) {
        setError('Pop-up blocked. Allow pop-ups for this site to view receipts.');
      }
    } catch (err) {
      setError(toSafeErrorMessage(err));
    } finally {
      setOpeningReceiptId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Expenses
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track property and portfolio operating expenses with optional
            private receipt attachments.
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Total Active Expenses
          </p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatPhp(stats.totalAmount)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Active Entries</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {stats.activeCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Top Category</p>
          <p className="mt-1 truncate text-lg font-bold text-teal-700">
            {stats.topCategory}
          </p>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative sm:w-60">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search category, description…"
              aria-label="Search expenses"
              className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            aria-label="Filter expenses by property"
            value={propertyFilter}
            onChange={(e) => setPropertyFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="ALL">All Properties</option>
            <option value="GENERAL">Portfolio-wide / General</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter expenses by category"
            value={effectiveCategoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.key} value={cat.key}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={includeVoid}
            onChange={(e) => setIncludeVoid(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-teal-600"
          />
          <span>Show voided</span>
        </label>
      </div>

      {/* Expense List */}
      {loading && expenses.length === 0 ? (
        <p className="text-sm text-slate-500">Loading expenses…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Receipt
            className="mx-auto h-8 w-8 text-slate-300"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            {expenses.length === 0
              ? 'No operating expenses recorded yet'
              : 'No expenses match this filter'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {expenses.length === 0
              ? 'Record utility bills, repairs, and upkeep costs to compute accurate net income.'
              : 'Try adjusting your search or property/category filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className={[
                'rounded-2xl border bg-white p-5 shadow-xs',
                item.isVoid
                  ? 'border-slate-200/70 opacity-75'
                  : 'border-slate-200',
              ].join(' ')}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                      {item.category}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      {item.propertyName ?? 'Portfolio-wide'}
                    </span>
                    {item.isVoid && (
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                        Void
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {item.description}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Date: {item.expenseDate}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                  <p
                    className={[
                      'text-lg font-bold',
                      item.isVoid
                        ? 'text-slate-400 line-through'
                        : 'text-slate-900',
                    ].join(' ')}
                  >
                    {formatPhp(item.amount)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.receiptPath && (
                      <button
                        type="button"
                        disabled={openingReceiptId === item.id}
                        onClick={() => void handleOpenReceipt(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {openingReceiptId === item.id
                            ? 'Opening…'
                            : 'Receipt'}
                        </span>
                      </button>
                    )}
                    {!item.isVoid && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setVoidTarget(item);
                            setVoidReason('');
                            setVoidError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Void Expense</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!saving) setModalOpen(false);
            }}
          />
          <div
            ref={formModalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-modal-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2
                id="expense-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                {editingExpense ? 'Edit Expense' : 'Add Expense'}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {modalError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleFormSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="expense-property"
                  className="block text-sm font-medium text-slate-700"
                >
                  Property <span className="text-slate-400">(optional)</span>
                </label>
                <select
                  id="expense-property"
                  value={propertyId}
                  onChange={(e) => setPropertyId(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Portfolio-wide / General</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="expense-category"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Category
                  </label>
                  <input
                    id="expense-category"
                    list="expense-category-presets"
                    type="text"
                    required
                    maxLength={80}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Utilities, Repairs…"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <datalist id="expense-category-presets">
                    {COMMON_EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="expense-date"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Expense Date
                  </label>
                  <input
                    id="expense-date"
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="expense-amount"
                  className="block text-sm font-medium text-slate-700"
                >
                  Amount (PHP)
                </label>
                <input
                  id="expense-amount"
                  type="number"
                  min={0.01}
                  max={9999999999.99}
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="expense-description"
                  className="block text-sm font-medium text-slate-700"
                >
                  Description
                </label>
                <textarea
                  id="expense-description"
                  rows={2}
                  required
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Monthly water bill, plumbing repair, etc."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="expense-receipt"
                  className="block text-sm font-medium text-slate-700"
                >
                  Private Receipt{' '}
                  <span className="text-slate-400">
                    (optional, JPEG/PNG/WebP/PDF, max 5 MB)
                  </span>
                </label>
                <input
                  ref={receiptInputRef}
                  id="expense-receipt"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleReceiptChange}
                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                />
                {(pendingFile || receiptPath) && (
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-teal-700">
                    <span className="flex items-center gap-1.5 truncate">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {pendingFile
                          ? `Selected: ${pendingFile.name}`
                          : 'Existing receipt attached'}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleClearReceipt}
                      className="shrink-0 font-semibold text-rose-700 hover:text-rose-800 disabled:opacity-50"
                    >
                      Remove receipt
                    </button>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {saving ? 'Saving…' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Void Expense Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/45"
            aria-hidden="true"
            onClick={() => {
              if (!voiding) setVoidTarget(null);
            }}
          />
          <div
            ref={voidModalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="void-expense-modal-title"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2
                id="void-expense-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                Void Expense
              </h2>
              <button
                type="button"
                disabled={voiding}
                onClick={() => setVoidTarget(null)}
                aria-label="Close modal"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Voiding <strong>{voidTarget.description}</strong> (
              {formatPhp(voidTarget.amount)}) excludes it from net income
              reports while keeping the audit trail intact.
            </p>

            {voidError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {voidError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleVoidSubmit(e)}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="void-expense-reason"
                  className="block text-sm font-medium text-slate-700"
                >
                  Reason <span className="text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="void-expense-reason"
                  rows={2}
                  maxLength={500}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Duplicate entry, refunded purchase, etc."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={voiding}
                  onClick={() => setVoidTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voiding}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {voiding ? 'Voiding…' : 'Confirm Void'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
