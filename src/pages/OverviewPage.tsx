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

const ROADMAP = [
  { phase: '01', name: 'Foundation', status: 'Active' },
  { phase: '02', name: 'Database Schema & RLS', status: 'Next' },
  { phase: '03', name: 'Auth & Role Guards', status: 'Planned' },
  { phase: '04', name: 'Super Admin Portal', status: 'Planned' },
  { phase: '05', name: 'Landlord Onboarding & Trial', status: 'Planned' },
  { phase: '06', name: 'Properties & Rooms', status: 'Planned' },
  { phase: '07', name: 'Tenant Invitations', status: 'Planned' },
  { phase: '08', name: 'Billing & Allocations', status: 'Planned' },
  { phase: '09', name: 'Tenant Portal', status: 'Planned' },
  { phase: '10', name: 'Rent Alert Engine', status: 'Planned' },
  { phase: '11', name: 'Expenses & Reports', status: 'Planned' },
  { phase: '12', name: 'Hardening & Release', status: 'Planned' },
] as const;

export function OverviewPage() {
  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 ring-1 ring-teal-600/15">
              Phase 01 · Foundation Ready
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              BoardMate Foundation
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Multi-tenant boarding house management built on React, Vite,
              TypeScript, PostgreSQL, and Supabase—engineered from day one for
              strict tenant isolation, responsive usability, and clean financial
              integrity.
            </p>
          </div>
          <Link
            to="/status"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            <span>Check System Status</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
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

      <section aria-labelledby="roadmap-heading" className="space-y-4">
        <h2
          id="roadmap-heading"
          className="text-lg font-semibold tracking-tight text-slate-900"
        >
          Phased Implementation Roadmap
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROADMAP.map((item) => {
            const isCurrent = item.status === 'Active';
            const isNext = item.status === 'Next';
            return (
              <div
                key={item.phase}
                className={[
                  'flex items-center justify-between gap-3 rounded-xl border px-4 py-3',
                  isCurrent
                    ? 'border-teal-600/30 bg-teal-50/70'
                    : 'border-slate-200 bg-white',
                ].join(' ')}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">
                    Phase {item.phase}
                  </p>
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {item.name}
                  </p>
                </div>
                <span
                  className={[
                    'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium',
                    isCurrent
                      ? 'bg-teal-600 text-white'
                      : isNext
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600',
                  ].join(' ')}
                >
                  {item.status}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
