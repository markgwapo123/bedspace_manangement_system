import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { LandlordBillRow } from '../../types/billing';
import type { LandlordNotificationRow } from '../../types/notifications';
import type { LandlordTenantRow } from '../../types/tenant';
import { LandlordAlertsPage } from './LandlordAlertsPage';

const SAMPLE_TENANTS: LandlordTenantRow[] = [
  {
    id: 't-1',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    roomId: 'r-1',
    roomNumber: '101',
    roomType: 'Bedspace',
    fullName: 'Ben Cruz',
    email: 'ben@example.com',
    phone: null,
    address: null,
    emergencyContact: null,
    status: 'ACTIVE',
    moveInDate: '2026-12-01',
    moveOutDate: null,
    rentDueDay: 5,
    monthlyRent: 3500,
    securityDeposit: 3500,
    outstandingBalance: 3500,
    latestInvitationId: null,
    latestInvitationStatus: 'ACCEPTED',
    latestInvitationExpiresAt: null,
  },
];

const SAMPLE_BILLS: LandlordBillRow[] = [
  {
    id: 'b-1',
    tenantId: 't-1',
    tenantName: 'Ben Cruz',
    tenantEmail: 'ben@example.com',
    tenantStatus: 'ACTIVE',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    roomId: 'r-1',
    roomNumber: '101',
    billingPeriodStart: '2027-01-01',
    billingPeriodEnd: '2027-01-31',
    dueDate: '2027-01-05',
    baseRent: 3500,
    adjustments: 0,
    amountDue: 3500,
    amountPaid: 0,
    balance: 3500,
    status: 'OVERDUE',
    effectiveStatus: 'OVERDUE',
    daysOverdue: 3,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
  },
];

const SAMPLE_NOTIFICATIONS: LandlordNotificationRow[] = [
  {
    id: 'n-1',
    tenantId: 't-1',
    tenantName: 'Ben Cruz',
    propertyName: 'Sunrise Dorm',
    roomNumber: '101',
    billId: 'b-1',
    billDueDate: '2027-01-05',
    billBalance: 3500,
    type: 'OVERDUE_DAILY',
    title: 'Rent Overdue Reminder',
    message: 'Your rent for Room 101 is overdue.',
    status: 'SENT',
    sentAt: '2027-01-08T01:00:00Z',
    readAt: null,
    createdAt: '2027-01-08T01:00:00Z',
  },
];

describe('LandlordAlertsPage', () => {
  it('lists sent alerts, runs on-demand automated reminders, and sends a one-way manual alert', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      tenants: SAMPLE_TENANTS,
      bills: SAMPLE_BILLS,
      notifications: SAMPLE_NOTIFICATIONS,
      error: null,
    });
    const onSendManual = vi.fn().mockResolvedValue({ error: null });
    const onRunSweep = vi.fn().mockResolvedValue({
      data: {
        upcoming5dSent: 1,
        dueTodaySent: 0,
        overdueDailySent: 2,
        billsMarkedOverdue: 1,
      },
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordAlertsPage
          loadData={loadData}
          onSendManual={onSendManual}
          onRunSweep={onRunSweep}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Rent Overdue Reminder')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run automated check/i }));
    expect(onRunSweep).toHaveBeenCalled();
    expect(await screen.findByText(/3 alert\(s\) sent/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /send manual alert/i }));
    await user.type(screen.getByLabelText(/alert title/i), 'January Rent Follow-up');
    await user.type(
      screen.getByLabelText(/message/i),
      'Hi Ben, please settle your balance today.',
    );
    await user.click(screen.getByRole('button', { name: /send alert$/i }));

    expect(onSendManual).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't-1',
        title: 'January Rent Follow-up',
        message: 'Hi Ben, please settle your balance today.',
      }),
    );
  });

  it('does not render empty-tenants warning when initial load fails', async () => {
    const loadData = vi.fn().mockResolvedValue({
      tenants: [],
      bills: [],
      notifications: [],
      error: 'Unable to reach the server.',
    });

    render(
      <MemoryRouter>
        <LandlordAlertsPage loadData={loadData} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Unable to reach the server.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/add and activate tenants/i),
    ).not.toBeInTheDocument();
  });
});
