import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import type { AuthContextData } from '../../types/auth';
import {
  GuestOnlyRoute,
  RequireActiveLandlordSubscription,
  RequireRole,
} from './RouteGuards';

function makeAuthValue(overrides: Partial<AuthContextValue>): AuthContextValue {
  return {
    status: 'unauthenticated',
    authContext: null,
    signIn: vi.fn(),
    registerLandlord: vi.fn(),
    completeLandlordOnboarding: vi.fn(),
    signOut: vi.fn(),
    refreshAuthContext: vi.fn(),
    ...overrides,
  };
}

const ACTIVE_LANDLORD: AuthContextData = {
  user: {
    id: 'u-landlord',
    email: 'landlord@example.com',
    fullName: 'Ana Santos',
    phone: null,
    role: 'LANDLORD',
    accountStatus: 'ACTIVE',
  },
  landlord: {
    id: 'lp-1',
    businessName: 'Sunrise Dorm',
    timezone: 'Asia/Manila',
    subscriptionStatus: 'TRIAL',
    subscriptionActive: true,
    trialEndsAt: '2027-01-30T00:00:00Z',
    currentPeriodEndsAt: null,
  },
  tenant: null,
};

const EXPIRED_LANDLORD: AuthContextData = {
  ...ACTIVE_LANDLORD,
  landlord: {
    ...ACTIVE_LANDLORD.landlord!,
    subscriptionStatus: 'EXPIRED',
    subscriptionActive: false,
  },
};

const SUSPENDED_TENANT: AuthContextData = {
  user: {
    id: 'u-tenant',
    email: 'tenant@example.com',
    fullName: 'Ben Cruz',
    phone: null,
    role: 'TENANT',
    accountStatus: 'SUSPENDED',
  },
  landlord: null,
  tenant: {
    activeTenantId: 't-1',
    hasActiveLandlordSubscription: true,
  },
};

describe('RouteGuards', () => {
  it('redirects unauthenticated visitors to /login', () => {
    render(
      <AuthContext.Provider value={makeAuthValue({ status: 'unauthenticated' })}>
        <MemoryRouter initialEntries={['/landlord/rooms']}>
          <Routes>
            <Route path="/login" element={<h1>Login Screen</h1>} />
            <Route
              path="/landlord/rooms"
              element={
                <RequireRole allowedRoles={['LANDLORD']}>
                  <h1>Landlord Rooms</h1>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: 'Login Screen' })).toBeInTheDocument();
  });

  it('redirects a Landlord trying to access /admin back to /landlord', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'authenticated',
          authContext: ACTIVE_LANDLORD,
        })}
      >
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route path="/landlord" element={<h1>Landlord Home</h1>} />
            <Route
              path="/admin"
              element={
                <RequireRole allowedRoles={['SUPER_ADMIN']}>
                  <h1>Admin Secret</h1>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: 'Landlord Home' })).toBeInTheDocument();
    expect(screen.queryByText('Admin Secret')).not.toBeInTheDocument();
  });

  it('blocks suspended accounts from entering any role portal', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'authenticated',
          authContext: SUSPENDED_TENANT,
        })}
      >
        <MemoryRouter initialEntries={['/tenant']}>
          <Routes>
            <Route
              path="/tenant"
              element={
                <RequireRole allowedRoles={['TENANT']}>
                  <h1>Tenant Home</h1>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: /account suspended/i })).toBeInTheDocument();
    expect(screen.queryByText('Tenant Home')).not.toBeInTheDocument();
  });

  it('blocks management routes when landlord subscription is expired', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'authenticated',
          authContext: EXPIRED_LANDLORD,
        })}
      >
        <MemoryRouter initialEntries={['/landlord/properties']}>
          <Routes>
            <Route
              path="/landlord/properties"
              element={
                <RequireRole allowedRoles={['LANDLORD']}>
                  <RequireActiveLandlordSubscription>
                    <h1>Properties CRUD</h1>
                  </RequireActiveLandlordSubscription>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole('heading', { name: /subscription expired/i })).toBeInTheDocument();
    expect(screen.queryByText('Properties CRUD')).not.toBeInTheDocument();
  });

  it('redirects authenticated users away from GuestOnlyRoute honoring role-compatible deep links', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'authenticated',
          authContext: ACTIVE_LANDLORD,
        })}
      >
        <MemoryRouter
          initialEntries={[{ pathname: '/login', state: { from: '/landlord/rooms' } }]}
        >
          <Routes>
            <Route
              path="/login"
              element={
                <GuestOnlyRoute>
                  <h1>Login Screen</h1>
                </GuestOnlyRoute>
              }
            />
            <Route path="/landlord/rooms" element={<h1>Landlord Rooms Deep Link</h1>} />
            <Route path="/landlord" element={<h1>Landlord Home</h1>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: 'Landlord Rooms Deep Link' }),
    ).toBeInTheDocument();
  });

  it('shows retryable error screen instead of onboarding when auth context load fails', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'error',
          authError: 'Unable to reach the server. Please check your connection and try again.',
        })}
      >
        <MemoryRouter initialEntries={['/landlord']}>
          <Routes>
            <Route
              path="/landlord"
              element={
                <RequireRole allowedRoles={['LANDLORD']}>
                  <h1>Landlord Home</h1>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /unable to load account/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText(/complete landlord setup/i)).not.toBeInTheDocument();
  });

  it('never shows landlord onboarding to a tenant-intent session awaiting activation', () => {
    render(
      <AuthContext.Provider
        value={makeAuthValue({
          status: 'needs_onboarding',
          pendingSignupIntent: 'TENANT',
        })}
      >
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route
              path="/login"
              element={
                <GuestOnlyRoute>
                  <h1>Login Screen</h1>
                </GuestOnlyRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /tenant activation pending/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/complete landlord setup/i)).not.toBeInTheDocument();
  });
});
