import {
  ArrowRight,
  Database,
  KeyRound,
  Lock,
  Shield,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';

const ROLES = [
  {
    name: 'Super Admin',
    boundary: 'Platform-wide governance, landlord subscriptions, announcements, and audit logs.',
  },
  {
    name: 'Landlord',
    boundary: 'Strictly scoped by landlord_id via PostgreSQL RLS to own properties, rooms, tenants, and billing.',
  },
  {
    name: 'Tenant',
    boundary: 'Own account, assigned room, personal rent bills, payment history, and read-only fallback on landlord expiry.',
  },
] as const;

const SECURITY_PILLARS = [
  {
    icon: Lock,
    title: 'PostgreSQL Row Level Security',
    detail: 'Multi-tenant isolation enforced directly inside PostgreSQL on every landlord-owned table.',
  },
  {
    icon: KeyRound,
    title: 'Browser Secret-Key Guard',
    detail: 'Startup env validation blocks service_role JWTs and sb_secret_ keys before any client is created.',
  },
  {
    icon: Shield,
    title: 'Zero Raw Error Leakage',
    detail: 'UI surfaces only allowlisted safe messages—never raw SQL errors, stack traces, or tokens.',
  },
  {
    icon: Database,
    title: 'ACID Financial Integrity',
    detail: 'Bills, payments, and allocations are immutable and updated atomically via PostgreSQL transactions.',
  },
] as const;

const CAPABILITIES = [
  { area: 'Governance', name: 'Super Admin Portal', status: 'Live' },
  { area: 'Subscriptions', name: '30-Day Trial & Manual Activation', status: 'Live' },
  { area: 'Inventory', name: 'Properties & Derived Room Occupancy', status: 'Live' },
  { area: 'Onboarding', name: 'Hashed One-Time Tenant Invitations', status: 'Live' },
  { area: 'Billing', name: 'Monthly Rent Bills & Auto-FIFO Payments', status: 'Live' },
  { area: 'Tenant Portal', name: 'Read-Only Fallback & Self-Service', status: 'Live' },
  { area: 'Automation', name: 'Automated Rent Alerts & Reminders', status: 'Live' },
  { area: 'Accounting', name: 'Operating Expenses & Private Receipts', status: 'Live' },
  { area: 'Analytics', name: 'Operational Reports & Safe CSV Export', status: 'Live' },
] as const;

export function OverviewPage() {
  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 ring-1 ring-teal-600/15">
              Production Architecture
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              BoardMate Platform
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Multi-tenant boarding house management built on React, Vite,
              TypeScript, PostgreSQL, and Supabase—engineered for strict tenant
              isolation, responsive usability, and ACID financial integrity.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/login"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            >
              <span>Sign in</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/status"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            >
              <span>System Status</span>
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="security-heading" className="space-y-4">
        <h2
          id="security-heading"
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          Security Baseline
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SECURITY_PILLARS.map(({ icon: Icon, title, detail }) => (
            <div
              key={title}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {detail}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="roles-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-teal-600" aria-hidden="true" />
          <h2
            id="roles-heading"
            className="text-lg font-semibold tracking-tight text-slate-900"
          >
            Role Access Boundaries
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {ROLES.map((role) => (
            <div
              key={role.name}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                {role.name}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {role.boundary}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="capabilities-heading" className="space-y-4">
        <h2
          id="capabilities-heading"
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          Platform Capabilities
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">
                  {item.area}
                </p>
                <p className="truncate text-sm font-semibold text-slate-900">
                  {item.name}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-700 ring-1 ring-teal-600/15">
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
