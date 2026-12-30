import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { LandlordBillRow, LandlordPaymentRow } from '../../types/billing';
import type { LandlordTenantRow } from '../../types/tenant';
import { LandlordPaymentsPage } from './LandlordPaymentsPage';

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
    status: 'UNPAID',
    effectiveStatus: 'UNPAID',
    daysOverdue: 0,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
  },
];

const SAMPLE_PAYMENTS: LandlordPaymentRow[] = [
  {
    id: 'pay-1',
    tenantId: 't-1',
    tenantName: 'Ben Cruz',
    amount: 1500,
    paymentDate: '2027-01-03',
    method: 'GCASH',
    referenceNumber: 'GC-1234',
    notes: 'Partial rent',
    isReversal: false,
    reversesPaymentId: null,
    isReversed: false,
    createdAt: '2027-01-03T00:00:00Z',
    allocations: [
      {
        id: 'al-1',
        billId: 'b-1',
        billingPeriodStart: '2027-01-01',
        billingPeriodEnd: '2027-01-31',
        dueDate: '2027-01-05',
        amountAllocated: 1500,
      },
    ],
  },
];

describe('LandlordPaymentsPage', () => {
  it('records a payment with auto-FIFO allocation and reverses an existing payment with a required reason', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      tenants: SAMPLE_TENANTS,
      bills: SAMPLE_BILLS,
      payments: SAMPLE_PAYMENTS,
      error: null,
    });
    const onRecordPayment = vi.fn().mockResolvedValue({ error: null });
    const onReversePayment = vi.fn().mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <LandlordPaymentsPage
          loadData={loadData}
          onRecordPayment={onRecordPayment}
          onReversePayment={onReversePayment}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText('GC-1234')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /record payment/i }));
    await user.clear(screen.getByLabelText(/payment amount/i));
    await user.type(screen.getByLabelText(/payment amount/i), '2000');
    await user.type(screen.getByLabelText(/reference number/i), 'CASH-77');
    await user.click(screen.getByRole('button', { name: /save payment/i }));

    expect(onRecordPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't-1',
        amount: 2000,
        referenceNumber: 'CASH-77',
      }),
    );

    await user.click(screen.getByRole('button', { name: /reverse/i }));
    await user.type(screen.getByLabelText(/reversal reason/i), 'Duplicate entry');
    await user.click(screen.getByRole('button', { name: /confirm reversal/i }));

    expect(onReversePayment).toHaveBeenCalledWith('pay-1', 'Duplicate entry');
  });

  it('seeds manual split from FIFO preview and shows a notice when deep-linked tenant has no open bills', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      tenants: SAMPLE_TENANTS,
      bills: SAMPLE_BILLS,
      payments: SAMPLE_PAYMENTS,
      error: null,
    });

    render(
      <MemoryRouter initialEntries={['/landlord/payments?tenant=missing-tenant']}>
        <LandlordPaymentsPage loadData={loadData} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/no open unpaid balance/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /record payment/i }));
    await user.click(screen.getByRole('button', { name: /manual split/i }));

    const allocInput = screen.getByLabelText(
      /allocation for 2027-01-01 to 2027-01-31/i,
    ) as HTMLInputElement;
    expect(allocInput.value).toBe('3500');
  });
});
