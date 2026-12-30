import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import { ActivateTenantPage } from './ActivateTenantPage';

const UNAUTH_CTX: AuthContextValue = {
  status: 'unauthenticated',
  authContext: null,
  signIn: vi.fn(),
  registerLandlord: vi.fn(),
  completeLandlordOnboarding: vi.fn(),
  signOut: vi.fn(),
  refreshAuthContext: vi.fn(),
};

describe('ActivateTenantPage', () => {
  it('shows invalid screen when token is missing or invalid', async () => {
    const preview = vi.fn().mockResolvedValue({ data: { valid: false }, error: null });

    render(
      <AuthContext.Provider value={UNAUTH_CTX}>
        <MemoryRouter initialEntries={['/activate?token=badtoken']}>
          <ActivateTenantPage previewInvitation={preview} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      await screen.findByRole('heading', { name: /invitation unavailable/i }),
    ).toBeInTheDocument();
  });

  it('displays invited room details and lets the tenant set their own password', async () => {
    const user = userEvent.setup();
    const preview = vi.fn().mockResolvedValue({
      data: {
        valid: true,
        tenantName: 'Carla Reyes',
        email: 'carla@example.com',
        propertyName: 'Sunrise Dorm',
        roomNumber: '101',
        expiresAt: '2027-01-02T00:00:00Z',
      },
      error: null,
    });
    const activate = vi.fn().mockResolvedValue({
      needsEmailConfirmation: false,
      error: null,
    });

    render(
      <AuthContext.Provider value={UNAUTH_CTX}>
        <MemoryRouter initialEntries={['/activate?token=goodtoken']}>
          <ActivateTenantPage
            previewInvitation={preview}
            onActivateNewAccount={activate}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText(/sunrise dorm/i)).toBeInTheDocument();
    expect(screen.getByText(/room 101/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^create password$/i), 'mysecretpass1');
    await user.type(screen.getByLabelText(/confirm password/i), 'mysecretpass1');
    await user.click(screen.getByRole('button', { name: /activate account/i }));

    expect(activate).toHaveBeenCalledWith({
      token: 'goodtoken',
      email: 'carla@example.com',
      password: 'mysecretpass1',
    });
  });

  it('blocks non-tenant signed-in accounts even when email matches and avoids flashing form while auth loads', async () => {
    const preview = vi.fn().mockResolvedValue({
      data: {
        valid: true,
        tenantName: 'Ana Santos',
        email: 'ana@example.com',
        propertyName: 'Sunrise Dorm',
        roomNumber: '101',
        expiresAt: '2027-01-02T00:00:00Z',
      },
      error: null,
    });

    const { rerender } = render(
      <AuthContext.Provider value={{ ...UNAUTH_CTX, status: 'loading' }}>
        <MemoryRouter initialEntries={['/activate?token=goodtoken']}>
          <ActivateTenantPage previewInvitation={preview} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.queryByLabelText(/^create password$/i)).not.toBeInTheDocument();

    rerender(
      <AuthContext.Provider
        value={{
          ...UNAUTH_CTX,
          status: 'authenticated',
          authContext: {
            user: {
              id: 'u-1',
              email: 'ana@example.com',
              fullName: 'Ana Santos',
              phone: null,
              role: 'LANDLORD',
              accountStatus: 'ACTIVE',
            },
            landlord: null,
            tenant: null,
          },
        }}
      >
        <MemoryRouter initialEntries={['/activate?token=goodtoken']}>
          <ActivateTenantPage previewInvitation={preview} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText(/cannot accept a tenant invitation/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /complete activation/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
  });
});
