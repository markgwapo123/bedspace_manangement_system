import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AdminLandlordRow } from '../../types/admin';
import { AdminLandlordsPage } from './AdminLandlordsPage';

const SAMPLE_LANDLORDS: AdminLandlordRow[] = [
  {
    landlordId: 'lp-1',
    userId: 'u-1',
    businessName: 'Sunrise Dorm',
    ownerName: 'Ana Santos',
    ownerEmail: 'ana@example.com',
    accountStatus: 'ACTIVE',
    timezone: 'Asia/Manila',
    subscriptionStatus: 'EXPIRED',
    subscriptionActive: false,
    planName: 'TRIAL',
    trialEndsAt: '2026-12-01T00:00:00Z',
    currentPeriodEndsAt: null,
    propertyCount: 2,
    roomCount: 12,
    activeTenantCount: 8,
    createdAt: '2026-11-01T00:00:00Z',
  },
  {
    landlordId: 'lp-2',
    userId: 'u-2',
    businessName: 'Harbor Lodge',
    ownerName: 'Leo Reyes',
    ownerEmail: 'leo@example.com',
    accountStatus: 'ACTIVE',
    timezone: 'Asia/Manila',
    subscriptionStatus: 'ACTIVE',
    subscriptionActive: true,
    planName: 'STANDARD',
    trialEndsAt: '2026-11-15T00:00:00Z',
    currentPeriodEndsAt: '2027-03-15T00:00:00Z',
    propertyCount: 1,
    roomCount: 6,
    activeTenantCount: 5,
    createdAt: '2026-10-15T00:00:00Z',
  },
];

describe('AdminLandlordsPage', () => {
  it('filters landlords by search query and submits subscription activation', async () => {
    const user = userEvent.setup();
    const loadLandlords = vi.fn().mockResolvedValue({
      data: SAMPLE_LANDLORDS,
      error: null,
    });
    const onActivate = vi.fn().mockResolvedValue({ error: null });

    render(
      <AdminLandlordsPage
        loadLandlords={loadLandlords}
        onActivateSubscription={onActivate}
      />,
    );

    expect(await screen.findByText('Sunrise Dorm')).toBeInTheDocument();
    expect(screen.getByText('Harbor Lodge')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/search landlords/i), 'Sunrise');
    expect(screen.getByText('Sunrise Dorm')).toBeInTheDocument();
    expect(screen.queryByText('Harbor Lodge')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /activate/i }));
    expect(
      screen.getByRole('dialog', { name: /activate subscription/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm activation/i }));
    expect(onActivate).toHaveBeenCalledWith(
      expect.objectContaining({
        landlordId: 'lp-1',
        months: 1,
        planName: 'STANDARD',
      }),
    );
  });

  it('excludes timestamp-expired trial rows from the TRIAL filter and includes them under EXPIRED', async () => {
    const user = userEvent.setup();
    const expiredTrialRow: AdminLandlordRow = {
      ...SAMPLE_LANDLORDS[0],
      landlordId: 'lp-expired-trial',
      businessName: 'Lapsed Trial Inn',
      subscriptionStatus: 'TRIAL',
      subscriptionActive: false,
    };

    render(
      <AdminLandlordsPage
        loadLandlords={vi
          .fn()
          .mockResolvedValue({ data: [expiredTrialRow], error: null })}
      />,
    );

    expect(await screen.findByText('Lapsed Trial Inn')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'TRIAL' }));
    expect(screen.queryByText('Lapsed Trial Inn')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'EXPIRED' }));
    expect(screen.getByText('Lapsed Trial Inn')).toBeInTheDocument();
  });
});
