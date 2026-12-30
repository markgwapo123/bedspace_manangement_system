import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../contexts/AuthContext';
import type {
  TenantBillRow,
  TenantOverviewData,
  TenantPaymentRow,
} from '../../types/tenantPortal';
import { TenantBoardingHousePage } from './TenantBoardingHousePage';
import { TenantHomePage } from './TenantHomePage';
import { TenantPaymentsPage } from './TenantPaymentsPage';
import { TenantProfilePage } from './TenantProfilePage';
import { TenantRentPage } from './TenantRentPage';

const SAMPLE_OVERVIEW: TenantOverviewData = {
  profile: {
    fullName: 'Ben Cruz',
    email: 'ben@example.com',
    phone: '09171234567',
    accountStatus: 'ACTIVE',
  },
  activeTenancy: {
    tenantId: 't-1',
    status: 'ACTIVE',
    moveInDate: '2026-12-01',
    rentDueDay: 5,
    monthlyRent: 3500,
    securityDeposit: 3500,
    phone: '09171234567',
    address: 'Quezon City',
    emergencyContact: 'Maria Cruz',
    landlordSubscriptionActive: true,
    property: {
      id: 'p-1',
      name: 'Sunrise Dorm',
      address: '123 Katipunan Ave',
      description: 'Clean and quiet boarding house',
      contactPhone: '09179998888',
      contactEmail: 'desk@sunrisedorm.ph',
      timezone: 'Asia/Manila',
    },
    room: {
      id: 'r-1',
      roomNumber: '101',
      roomType: 'Bedspace',
      capacity: 4,
      monthlyRate: 3500,
      description: 'Lower bunk near window',
    },
  },
  summary: {
    totalBilled: 7000,
    totalPaid: 3500,
    outstandingBalance: 3500,
    overdueBills: 1,
    openBills: 1,
    unreadNotifications: 1,
  },
  nextDueBill: {
    id: 'b-2',
    propertyName: 'Sunrise Dorm',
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
    daysOverdue: 4,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
  },
  recentNotifications: [
    {
      id: 'n-1',
      type: 'OVERDUE_DAILY',
      title: 'Rent Overdue',
      message: 'Your January rent is 4 days overdue.',
      readAt: null,
      createdAt: '2027-01-09T00:00:00Z',
    },
  ],
};

const SAMPLE_BILLS: TenantBillRow[] = [
  SAMPLE_OVERVIEW.nextDueBill!,
  {
    id: 'b-1',
    propertyName: 'Sunrise Dorm',
    roomNumber: '101',
    billingPeriodStart: '2026-12-01',
    billingPeriodEnd: '2026-12-31',
    dueDate: '2026-12-05',
    baseRent: 3500,
    adjustments: 0,
    amountDue: 3500,
    amountPaid: 3500,
    balance: 0,
    status: 'PAID',
    effectiveStatus: 'PAID',
    daysOverdue: 0,
    notes: null,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const SAMPLE_PAYMENTS: TenantPaymentRow[] = [
  {
    id: 'pay-1',
    amount: 3500,
    paymentDate: '2026-12-03',
    method: 'GCASH',
    referenceNumber: 'GC-9001',
    notes: 'December rent',
    isReversal: false,
    reversesPaymentId: null,
    isReversed: false,
    createdAt: '2026-12-03T00:00:00Z',
    allocations: [
      {
        id: 'al-1',
        billId: 'b-1',
        billingPeriodStart: '2026-12-01',
        billingPeriodEnd: '2026-12-31',
        dueDate: '2026-12-05',
        amountAllocated: 3500,
      },
    ],
  },
];

describe('Tenant Portal Pages', () => {
  it('renders TenantHomePage with assigned property, overdue balance, and recent alert', async () => {
    const loadData = vi.fn().mockResolvedValue({
      overview: SAMPLE_OVERVIEW,
      announcements: [],
      error: null,
    });

    render(
      <MemoryRouter>
        <TenantHomePage loadData={loadData} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Sunrise Dorm')).toBeInTheDocument();
    expect(screen.getByText(/room 101 · bedspace/i)).toBeInTheDocument();
    expect(screen.getByText(/^4 days overdue$/i)).toBeInTheDocument();
    expect(screen.getByText('Rent Overdue')).toBeInTheDocument();
  });

  it('renders TenantBoardingHousePage with property contact details and room info', async () => {
    const loadOverview = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_OVERVIEW, error: null });

    render(
      <MemoryRouter>
        <TenantBoardingHousePage loadOverview={loadOverview} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Sunrise Dorm')).toBeInTheDocument();
    expect(screen.getByText('desk@sunrisedorm.ph')).toBeInTheDocument();
    expect(screen.getByText('Lower bunk near window')).toBeInTheDocument();
  });

  it('renders TenantRentPage and filters bills by status', async () => {
    const user = userEvent.setup();
    const loadBills = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_BILLS, error: null });

    render(
      <MemoryRouter>
        <TenantRentPage loadBills={loadBills} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/2027-01-01 to 2027-01-31/)).toBeInTheDocument();
    expect(screen.getByText(/2026-12-01 to 2026-12-31/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^paid$/i }));
    expect(screen.queryByText(/2027-01-01 to 2027-01-31/)).not.toBeInTheDocument();
    expect(screen.getByText(/2026-12-01 to 2026-12-31/)).toBeInTheDocument();
  });

  it('renders TenantPaymentsPage with official payments and bill allocations', async () => {
    const loadPayments = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_PAYMENTS, error: null });

    render(
      <MemoryRouter>
        <TenantPaymentsPage loadPayments={loadPayments} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('GC-9001')).toBeInTheDocument();
    expect(screen.getByText(/2026-12-01–2026-12-31/)).toBeInTheDocument();
  });

  it('lets an active tenant update contact details and disables contact edits in read-only mode', async () => {
    const user = userEvent.setup();
    const loadOverview = vi
      .fn()
      .mockResolvedValue({ data: SAMPLE_OVERVIEW, error: null });
    const onUpdateProfile = vi.fn().mockResolvedValue({ error: null });

    const { unmount } = render(
      <MemoryRouter>
        <TenantProfilePage
          loadOverview={loadOverview}
          onUpdateProfile={onUpdateProfile}
        />
      </MemoryRouter>,
    );

    const phoneInput = await screen.findByLabelText(/phone number/i);
    await user.clear(phoneInput);
    await user.type(phoneInput, '09180001111');
    await user.click(screen.getByRole('button', { name: /save contact details/i }));

    expect(onUpdateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '09180001111' }),
    );

    unmount();

    const readOnlyOverview: TenantOverviewData = {
      ...SAMPLE_OVERVIEW,
      activeTenancy: {
        ...SAMPLE_OVERVIEW.activeTenancy!,
        landlordSubscriptionActive: false,
      },
    };
    const loadReadOnly = vi
      .fn()
      .mockResolvedValue({ data: readOnlyOverview, error: null });

    render(
      <MemoryRouter>
        <TenantProfilePage
          loadOverview={loadReadOnly}
          onUpdateProfile={onUpdateProfile}
        />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/read-only mode/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /save contact details/i }),
    ).toBeDisabled();
  });

  it('does not falsely claim tenancy ended on TenantBoardingHousePage load error', async () => {
    const loadOverview = vi.fn().mockResolvedValue({
      data: null,
      error: 'Unable to reach the server.',
    });

    render(
      <MemoryRouter>
        <TenantBoardingHousePage loadOverview={loadOverview} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Unable to reach the server.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/no active boarding house assignment/i),
    ).not.toBeInTheDocument();
  });

  it('preserves save notice on refresh failure, syncs AuthContext, and respects cleared tenancy phone', async () => {
    const user = userEvent.setup();
    const refreshAuthContext = vi.fn().mockResolvedValue(undefined);
    const authValue: AuthContextValue = {
      status: 'authenticated',
      authContext: null,
      signIn: vi.fn(),
      registerLandlord: vi.fn(),
      completeLandlordOnboarding: vi.fn(),
      signOut: vi.fn(),
      refreshAuthContext,
    };

    const clearedPhoneOverview: TenantOverviewData = {
      ...SAMPLE_OVERVIEW,
      activeTenancy: {
        ...SAMPLE_OVERVIEW.activeTenancy!,
        phone: null,
      },
    };
    const loadOverview = vi
      .fn()
      .mockResolvedValueOnce({ data: clearedPhoneOverview, error: null })
      .mockResolvedValueOnce({ data: null, error: 'Transient error' });
    const onUpdateProfile = vi.fn().mockResolvedValue({ error: null });

    render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter>
          <TenantProfilePage
            loadOverview={loadOverview}
            onUpdateProfile={onUpdateProfile}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const phoneInput = (await screen.findByLabelText(
      /phone number/i,
    )) as HTMLInputElement;
    expect(phoneInput.value).toBe('');

    await user.type(phoneInput, '09171112222');
    await user.click(
      screen.getByRole('button', { name: /save contact details/i }),
    );

    expect(refreshAuthContext).toHaveBeenCalled();
    expect(await screen.findByText(/contact details updated/i)).toBeInTheDocument();
  });
});
