import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  DoorOpen,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types/database';

interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  readonly end?: boolean;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  LANDLORD: 'Landlord',
  TENANT: 'Tenant',
};

const ROLE_NAV: Record<UserRole, readonly NavItem[]> = {
  SUPER_ADMIN: [
    { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/admin/landlords', label: 'Landlords', icon: Users },
    { to: '/admin/properties', label: 'Properties', icon: Building2 },
    { to: '/admin/tenants', label: 'Tenants', icon: UserCircle },
    { to: '/admin/subscriptions', label: 'Subscriptions', icon: ShieldCheck },
    { to: '/admin/transactions', label: 'Transactions', icon: Wallet },
    { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
  ],
  LANDLORD: [
    { to: '/landlord', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/landlord/properties', label: 'Properties', icon: Building2 },
    { to: '/landlord/rooms', label: 'Rooms', icon: DoorOpen },
    { to: '/landlord/tenants', label: 'Tenants', icon: Users },
    { to: '/landlord/billing', label: 'Rent & Billing', icon: FileText },
    { to: '/landlord/payments', label: 'Payments', icon: CreditCard },
    { to: '/landlord/alerts', label: 'Rent Alerts', icon: Bell },
    { to: '/landlord/expenses', label: 'Expenses', icon: Receipt },
    { to: '/landlord/reports', label: 'Reports & Analytics', icon: BarChart3 },
    { to: '/landlord/subscription', label: 'Subscription', icon: ShieldCheck },
    { to: '/landlord/settings', label: 'Settings', icon: Settings },
  ],
  TENANT: [
    { to: '/tenant', label: 'Home', icon: Home, end: true },
    { to: '/tenant/boarding-house', label: 'My Boarding House', icon: Building2 },
    { to: '/tenant/rent', label: 'My Rent', icon: FileText },
    { to: '/tenant/payments', label: 'Payment History', icon: CreditCard },
    { to: '/tenant/notifications', label: 'Notifications', icon: Bell },
    { to: '/tenant/profile', label: 'My Profile', icon: UserCircle },
  ],
};

function BrandHeader({ subtitle }: { readonly subtitle: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white shadow-xs">
        <Building2 className="h-5 w-5" aria-hidden={true} />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-base font-semibold tracking-tight text-slate-900">
          BoardMate
        </p>
        <p className="truncate text-xs text-slate-500">{subtitle}</p>
      </div>
    </div>
  );
}

function NavList({
  items,
  onNavigate,
}: {
  readonly items: readonly NavItem[];
  readonly onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Portal navigation" className="flex flex-col gap-1">
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            [
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600',
              isActive
                ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-600/15'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            ].join(' ')
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function RoleShell({
  role,
  children,
}: {
  readonly role: UserRole;
  readonly children: ReactNode;
}) {
  const { authContext, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { pathname } = useLocation();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const navItems = ROLE_NAV[role];
  const roleLabel = ROLE_LABELS[role];
  const subtitle =
    role === 'LANDLORD' && authContext?.landlord?.businessName
      ? authContext.landlord.businessName
      : `${roleLabel} Portal`;

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (drawerOpen) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const userFooter = (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900">
          {authContext?.user.fullName || authContext?.user.email}
        </p>
        <p className="truncate text-xs text-slate-500">
          {authContext?.user.email}
        </p>
        <span className="mt-1.5 inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
          {roleLabel}
        </span>
      </div>
      <button
        type="button"
        onClick={() => void handleSignOut()}
        disabled={signingOut}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
      >
        <LogOut className="h-4 w-4" aria-hidden={true} />
        <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
      </button>
    </div>
  );

  const showTenantInactiveLandlordNotice =
    role === 'TENANT' &&
    authContext?.tenant !== null &&
    authContext?.tenant !== undefined &&
    authContext.tenant.activeTenantId !== null &&
    !authContext.tenant.hasActiveLandlordSubscription;

  const showTenantPastTenancyNotice =
    role === 'TENANT' &&
    authContext?.tenant !== null &&
    authContext?.tenant !== undefined &&
    authContext.tenant.activeTenantId === null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-slate-200 lg:bg-white lg:p-5">
        <div className="space-y-6 overflow-y-auto">
          <BrandHeader subtitle={subtitle} />
          <NavList items={navItems} />
        </div>
        {userFooter}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-xs lg:hidden">
        <BrandHeader subtitle={subtitle} />
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="role-nav-drawer"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
        >
          <Menu className="h-5 w-5" aria-hidden={true} />
        </button>
      </header>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            id="role-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Portal navigation menu"
            className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col justify-between bg-white p-5 shadow-xl"
          >
            <div className="space-y-6 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <BrandHeader subtitle={subtitle} />
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
                >
                  <X className="h-5 w-5" aria-hidden={true} />
                </button>
              </div>
              <NavList items={navItems} onNavigate={() => setDrawerOpen(false)} />
            </div>
            {userFooter}
          </div>
        </div>
      )}

      {/* Main content */}
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-5xl space-y-6">
          {showTenantInactiveLandlordNotice && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden={true}
              />
              <div>
                <p className="font-semibold">Limited Read-Only Mode</p>
                <p className="mt-0.5 text-amber-900">
                  Your landlord&apos;s BoardMate subscription is currently inactive.
                  You can still view your profile, historical rent bills, and
                  payment history; landlord-dependent services are temporarily
                  unavailable.
                </p>
              </div>
            </div>
          )}
          {showTenantPastTenancyNotice && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                aria-hidden={true}
              />
              <div>
                <p className="font-semibold text-slate-900">
                  Past Tenancy — Read-Only History
                </p>
                <p className="mt-0.5">
                  You do not have an active room assignment right now. Your
                  historical rent bills, payment records, and notifications
                  remain available to view.
                </p>
              </div>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
