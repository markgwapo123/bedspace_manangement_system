import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import { LandlordDashboardPage } from './LandlordDashboardPage';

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

describe('LandlordDashboardPage', () => {
  it('renders live portfolio KPIs, payment breakdown, and announcements', async () => {
    const loader = vi.fn().mockResolvedValue({
      summary: {
        totalProperties: 3,
        totalRooms: 18,
        occupiedRooms: 14,
        availableRooms: 3,
        fullRooms: 8,
        maintenanceRooms: 1,
        activeTenants: 21,
        paidBills: 16,
        partialBills: 2,
        unpaidBills: 2,
        overdueBills: 1,
        totalRentCollected: 62500,
        outstandingBalance: 9400,
      },
      announcements: [
        {
          id: 'ann-1',
          title: 'Holiday Support Hours',
          body: 'Support is available 9 AM – 5 PM PHT.',
          publishedAt: '2026-12-30T01:00:00Z',
        },
      ],
      error: null,
    });

    render(
      <AuthContext.Provider value={MOCK_AUTH}>
        <MemoryRouter>
          <LandlordDashboardPage loadData={loader} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText('21')).toBeInTheDocument();
    expect(screen.getByText('Holiday Support Hours')).toBeInTheDocument();
    expect(screen.getByText(/free trial/i)).toBeInTheDocument();
  });
});
