import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AdminDashboardPage } from './AdminDashboardPage';

describe('AdminDashboardPage', () => {
  it('renders platform KPIs and recent audit entries', async () => {
    const loader = vi.fn().mockResolvedValue({
      summary: {
        totalLandlords: 14,
        trialSubscriptions: 6,
        activeSubscriptions: 5,
        expiredOrDisabledSubscriptions: 3,
        totalProperties: 22,
        totalRooms: 110,
        activeTenants: 81,
        totalRevenue: 32000,
        transactionsByType: [],
      },
      recentLogs: [
        {
          id: 'log-1',
          actorRole: 'SUPER_ADMIN',
          action: 'SUBSCRIPTION_ACTIVATED',
          entityType: 'subscriptions',
          entityId: 'sub-1',
          metadata: { months: 3 },
          createdAt: '2026-12-30T08:00:00Z',
        },
      ],
      error: null,
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage loadData={loader} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('14')).toBeInTheDocument();
    expect(screen.getByText('81')).toBeInTheDocument();
    expect(screen.getByText('SUBSCRIPTION_ACTIVATED')).toBeInTheDocument();
  });

  it('renders sanitized error state when loading fails', async () => {
    const loader = vi.fn().mockResolvedValue({
      summary: null,
      recentLogs: [],
      error: 'Something went wrong. Please try again later.',
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage loadData={loader} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Something went wrong. Please try again later.'),
    ).toBeInTheDocument();
  });
});
