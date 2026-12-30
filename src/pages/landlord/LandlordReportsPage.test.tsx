import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { OperationalReportData } from '../../types/expensesReports';
import type { PropertySummaryRow } from '../../types/property';
import { LandlordReportsPage } from './LandlordReportsPage';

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
    totalRooms: 4,
    occupiedRooms: 3,
    availableRooms: 1,
    fullRooms: 2,
    maintenanceRooms: 0,
    totalCapacity: 10,
    activeTenants: 7,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const SAMPLE_REPORT: OperationalReportData = {
  financialSummary: {
    rentBilled: 14000,
    rentCollected: 10500,
    totalExpenses: 4250.5,
    netIncome: 6249.5,
    collectionRatePct: 75,
    outstandingBalance: 3500,
    overdueBalance: 3500,
  },
  occupancySummary: {
    totalRooms: 4,
    occupiedRooms: 3,
    availableRooms: 1,
    fullRooms: 2,
    maintenanceRooms: 0,
    totalCapacity: 10,
    activeTenants: 7,
    occupancyRatePct: 70,
  },
  monthlyTrend: [
    {
      month: '2027-01',
      rentBilled: 14000,
      rentCollected: 10500,
      expenses: 4250.5,
      netIncome: 6249.5,
    },
  ],
  expensesByCategory: [
    { category: 'Utilities', count: 1, totalAmount: 4250.5 },
  ],
  propertyBreakdown: [
    {
      propertyId: 'p-1',
      propertyName: 'Sunrise Dorm',
      activeTenants: 7,
      totalCapacity: 10,
      rentBilled: 14000,
      rentCollected: 10500,
      outstandingBalance: 3500,
      expenses: 4250.5,
      netIncome: 6249.5,
    },
  ],
  outstandingTenants: [
    {
      tenantId: 't-1',
      fullName: 'Ben Cruz',
      propertyName: 'Sunrise Dorm',
      roomNumber: '101',
      openBills: 1,
      overdueBills: 1,
      outstandingBalance: 3500,
    },
  ],
};

describe('LandlordReportsPage', () => {
  it('renders financial KPIs, occupancy rate, monthly cashflow, expense categories, and outstanding balances', async () => {
    const loadReport = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      report: SAMPLE_REPORT,
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordReportsPage loadReport={loadReport} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/75\.0% collected/i)).toBeInTheDocument();
    expect(screen.getByText(/70\.0%/)).toBeInTheDocument();
    expect(screen.getByText('2027-01')).toBeInTheDocument();
    expect(screen.getByText('Utilities')).toBeInTheDocument();
    expect(screen.getByText('Ben Cruz')).toBeInTheDocument();
  });

  it('guards invalid date ranges without firing loadReport and shows no-bills note when rentBilled is 0', async () => {
    const user = userEvent.setup();
    const loadReport = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      report: {
        ...SAMPLE_REPORT,
        financialSummary: {
          ...SAMPLE_REPORT.financialSummary,
          rentBilled: 0,
          rentCollected: 500,
          collectionRatePct: 0,
        },
      },
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordReportsPage loadReport={loadReport} />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/no bills due in period/i)).toBeInTheDocument();
    const callsAfterMount = loadReport.mock.calls.length;

    const startInput = screen.getByLabelText(/start date/i);
    await user.clear(startInput);
    await user.type(startInput, '2099-12-31');

    expect(loadReport.mock.calls.length).toBe(callsAfterMount);
    expect(screen.getByRole('button', { name: /export csv/i })).toBeDisabled();
  });
});
