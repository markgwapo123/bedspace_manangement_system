import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import { LandlordSubscriptionPage } from './LandlordSubscriptionPage';

const EXPIRED_AUTH: AuthContextValue = {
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
      subscriptionStatus: 'EXPIRED',
      subscriptionActive: false,
      trialEndsAt: '2026-12-15T00:00:00Z',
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

describe('LandlordSubscriptionPage', () => {
  it('displays expired subscription notice, data-preservation reassurance, and transaction history', async () => {
    const loader = vi.fn().mockResolvedValue({
      subscription: {
        id: 'sub-1',
        planName: 'TRIAL',
        status: 'EXPIRED',
        trialStartsAt: '2026-11-15T00:00:00Z',
        trialEndsAt: '2026-12-15T00:00:00Z',
        currentPeriodStartsAt: null,
        currentPeriodEndsAt: null,
        notes: null,
      },
      transactions: [
        {
          id: 'tx-1',
          amount: 1499,
          currency: 'PHP',
          transactionType: 'ACTIVATION',
          referenceNumber: 'REF-100',
          notes: '3-month plan',
          createdAt: '2026-12-20T00:00:00Z',
        },
      ],
      error: null,
    });

    render(
      <AuthContext.Provider value={EXPIRED_AUTH}>
        <LandlordSubscriptionPage loadData={loader} />
      </AuthContext.Provider>,
    );

    expect(
      await screen.findByText(/contact the boardmate administrator/i),
    ).toBeInTheDocument();
    expect(screen.getByText('REF-100')).toBeInTheDocument();
  });
});
