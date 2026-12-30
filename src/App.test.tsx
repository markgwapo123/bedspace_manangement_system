import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { AuthContext, type AuthContextValue } from './contexts/AuthContext';

function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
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

describe('AppRoutes', () => {
  it('redirects unauthenticated visitors at / to the Sign In page', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'unauthenticated' })}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /sign in to boardmate/i }),
    ).toBeInTheDocument();
  });

  it('renders the BoardMate Foundation overview at /overview', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'unconfigured' })}>
        <MemoryRouter initialEntries={['/overview']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /boardmate foundation/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Phase 01 · Foundation Ready')).toBeInTheDocument();
  });

  it('renders the Landlord Registration page with free trial notice at /register', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'unauthenticated' })}>
        <MemoryRouter initialEntries={['/register']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /register as landlord/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/one-calendar-month free trial/i)).toBeInTheDocument();
  });

  it('shows loading state at / instead of flashing OverviewPage while auth loads', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'loading' })}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/loading workspace/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /boardmate foundation/i }),
    ).not.toBeInTheDocument();
  });

  it('shows onboarding screen at / when status is needs_onboarding', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'needs_onboarding' })}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /complete landlord setup/i }),
    ).toBeInTheDocument();
  });

  it('renders a clean 404 page for unknown routes', () => {
    render(
      <AuthContext.Provider value={makeAuth({ status: 'unauthenticated' })}>
        <MemoryRouter initialEntries={['/does-not-exist']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /page not found/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to overview/i })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
