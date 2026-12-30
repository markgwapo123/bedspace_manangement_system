import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import type { PropertySummaryRow } from '../../types/property';
import { LandlordPropertiesPage } from './LandlordPropertiesPage';

const MOCK_AUTH: AuthContextValue = {
  status: 'authenticated',
  authContext: {
    user: {
      id: 'u-1',
      email: 'owner@example.com',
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
  },
  signIn: vi.fn(),
  registerLandlord: vi.fn(),
  completeLandlordOnboarding: vi.fn(),
  signOut: vi.fn(),
  refreshAuthContext: vi.fn(),
};

const SAMPLE_PROPERTIES: PropertySummaryRow[] = [
  {
    id: 'p-1',
    name: 'Sunrise Residences',
    address: '123 Katipunan Ave',
    description: 'Walkable to campus',
    contactPhone: '09171234567',
    contactEmail: 'desk@sunrise.ph',
    timezone: 'Asia/Manila',
    isActive: true,
    totalRooms: 8,
    occupiedRooms: 6,
    availableRooms: 1,
    fullRooms: 4,
    maintenanceRooms: 1,
    totalCapacity: 24,
    activeTenants: 18,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

describe('LandlordPropertiesPage', () => {
  it('renders properties with occupancy summaries and submits a new property', async () => {
    const user = userEvent.setup();
    const loadProperties = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_PROPERTIES, error: null });
    const onSaveProperty = vi.fn().mockResolvedValue({ error: null });

    render(
      <AuthContext.Provider value={MOCK_AUTH}>
        <MemoryRouter>
          <LandlordPropertiesPage
            loadProperties={loadProperties}
            onSaveProperty={onSaveProperty}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText('Sunrise Residences')).toBeInTheDocument();
    expect(screen.getByText(/18 \/ 24 beds/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add property/i }));
    await user.type(screen.getByLabelText(/property name/i), 'Harbor Dorm');
    await user.type(screen.getByLabelText(/address/i), '45 Pier Road');
    await user.click(screen.getByRole('button', { name: /create property/i }));

    expect(onSaveProperty).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Harbor Dorm',
        address: '45 Pier Road',
        timezone: 'Asia/Manila',
      }),
    );
  });
});
