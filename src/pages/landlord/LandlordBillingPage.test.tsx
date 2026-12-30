import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { LandlordBillRow } from '../../types/billing';
import type { PropertySummaryRow } from '../../types/property';
import type { LandlordTenantRow } from '../../types/tenant';
import { LandlordBillingPage } from './LandlordBillingPage';

const SAMPLE_PROPERTIES: PropertySummaryRow[] = [
  {
    id: 'p-1',
    name: 'Sunrise Dorm',
    address: '123 Katipunan Ave',
    description: null,
    contactPhone: null,
    contactEmail: null,
    timezone: 'Asia/Manila',
    isActive: true,
    totalRooms: 1,
    occupiedRooms: 1,
    availableRooms: 0,
    fullRooms: 0,
    maintenanceRooms: 0,
    totalCapacity: 4,
    activeTenants: 1,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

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
    daysOverdue: 12,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
  },
];

describe('LandlordBillingPage', () => {
  it('lists bills with overdue days, creates an itemized bill, and supports batch monthly generation', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      tenants: SAMPLE_TENANTS,
      bills: SAMPLE_BILLS,
      error: null,
    });
    const onCreateBill = vi.fn().mockResolvedValue({ error: null });
    const onGenerateMonthly = vi.fn().mockResolvedValue({
      createdCount: 1,
      skippedCount: 0,
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordBillingPage
          loadData={loadData}
          onCreateBill={onCreateBill}
          onGenerateMonthly={onGenerateMonthly}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument();
    expect(screen.getByText(/12 days overdue/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /create bill/i }));
    await user.clear(screen.getByLabelText(/adjustments/i));
    await user.type(screen.getByLabelText(/adjustments/i), '250');
    await user.click(screen.getByRole('button', { name: /save bill/i }));

    expect(onCreateBill).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't-1',
        baseRent: 3500,
        adjustments: 250,
      }),
    );

    await user.click(screen.getByRole('button', { name: /generate monthly/i }));
    await user.click(screen.getByRole('button', { name: /generate bills/i }));

    expect(onGenerateMonthly).toHaveBeenCalled();
  });

  it('clamps due date to the selected periodStart month (e.g., Feb 28) and masks balance on VOID bills', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      tenants: [
        SAMPLE_TENANTS[0],
        {
          ...SAMPLE_TENANTS[0],
          id: 't-2',
          fullName: 'Carla Reyes',
          email: 'carla@example.com',
          rentDueDay: 31,
        },
      ],
      bills: [
        {
          ...SAMPLE_BILLS[0],
          id: 'b-void',
          status: 'VOID',
          effectiveStatus: 'VOID',
          daysOverdue: 0,
          balance: 3500,
        },
      ],
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordBillingPage loadData={loadData} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /create bill/i }));
    const periodStartInput = screen.getByLabelText(/period start/i);
    await user.clear(periodStartInput);
    await user.type(periodStartInput, '2026-02-01');
    await user.selectOptions(screen.getByLabelText(/active tenant/i), 't-2');

    expect(
      (screen.getByLabelText(/due date/i) as HTMLInputElement).value,
    ).toBe('2026-02-28');
  });
});
