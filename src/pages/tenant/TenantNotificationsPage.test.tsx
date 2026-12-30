import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import type { TenantNotificationRow } from '../../types/notifications';
import { TenantNotificationsPage } from './TenantNotificationsPage';

const SAMPLE_ALERTS: TenantNotificationRow[] = [
  {
    id: 'n-1',
    propertyName: 'Sunrise Dorm',
    billId: 'b-1',
    billDueDate: '2027-01-05',
    billBalance: 3500,
    type: 'DUE_TODAY',
    title: 'Rent Due Today',
    message: 'Your January rent of ₱3,500.00 is due today.',
    sentAt: '2027-01-05T00:05:00Z',
    readAt: null,
    createdAt: '2027-01-05T00:05:00Z',
  },
  {
    id: 'n-2',
    propertyName: 'Sunrise Dorm',
    billId: null,
    billDueDate: null,
    billBalance: null,
    type: 'MANUAL_ALERT',
    title: 'Water Maintenance Notice',
    message: 'Water tank cleaning tomorrow 9 AM.',
    sentAt: '2027-01-04T08:00:00Z',
    readAt: '2027-01-04T09:00:00Z',
    createdAt: '2027-01-04T08:00:00Z',
  },
];

function makeAuth(activeSub: boolean): AuthContextValue {
  return {
    status: 'authenticated',
    authContext: {
      user: {
        id: 'u-1',
        email: 'ben@example.com',
        fullName: 'Ben Cruz',
        phone: null,
        role: 'TENANT',
        accountStatus: 'ACTIVE',
      },
      landlord: null,
      tenant: {
        activeTenantId: 't-1',
        hasActiveLandlordSubscription: activeSub,
      },
    },
    signIn: vi.fn(),
    registerLandlord: vi.fn(),
    completeLandlordOnboarding: vi.fn(),
    signOut: vi.fn(),
    refreshAuthContext: vi.fn(),
  };
}

describe('TenantNotificationsPage', () => {
  it('lists notifications, marks a single alert as read, and blocks mark-read in read-only mode', async () => {
    const user = userEvent.setup();
    const loadNotifications = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_ALERTS, error: null });
    const onMarkRead = vi.fn().mockResolvedValue({ updatedCount: 1, error: null });

    const { unmount } = render(
      <AuthContext.Provider value={makeAuth(true)}>
        <MemoryRouter>
          <TenantNotificationsPage
            loadNotifications={loadNotifications}
            onMarkRead={onMarkRead}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText('Rent Due Today')).toBeInTheDocument();
    expect(screen.getByText('Water Maintenance Notice')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /mark "rent due today" as read/i }),
    );
    expect(onMarkRead).toHaveBeenCalledWith('n-1');

    unmount();

    render(
      <AuthContext.Provider value={makeAuth(false)}>
        <MemoryRouter>
          <TenantNotificationsPage
            loadNotifications={loadNotifications}
            onMarkRead={onMarkRead}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText('Rent Due Today')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /mark all as read/i }),
    ).toBeDisabled();
  });
});
