import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { LandlordExpenseRow } from '../../types/expensesReports';
import type { PropertySummaryRow } from '../../types/property';
import { LandlordExpensesPage } from './LandlordExpensesPage';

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

const SAMPLE_EXPENSES: LandlordExpenseRow[] = [
  {
    id: 'e-1',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    category: 'Utilities',
    description: 'Meralco January electricity',
    amount: 4250.5,
    expenseDate: '2027-01-12',
    receiptPath: null,
    isVoid: false,
    createdAt: '2027-01-12T00:00:00Z',
    updatedAt: '2027-01-12T00:00:00Z',
  },
];

describe('LandlordExpensesPage', () => {
  it('lists operating expenses, creates a new expense, and soft-voids an existing expense', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      expenses: SAMPLE_EXPENSES,
      error: null,
    });
    const onSaveExpense = vi.fn().mockResolvedValue({ error: null });
    const onVoidExpense = vi.fn().mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <LandlordExpensesPage
          loadData={loadData}
          onSaveExpense={onSaveExpense}
          onVoidExpense={onVoidExpense}
        />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Meralco January electricity'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add expense/i }));
    await user.clear(screen.getByLabelText(/^category$/i));
    await user.type(screen.getByLabelText(/^category$/i), 'Repairs');
    await user.type(screen.getByLabelText(/description/i), 'Sink faucet replacement');
    await user.clear(screen.getByLabelText(/amount/i));
    await user.type(screen.getByLabelText(/amount/i), '850');
    await user.click(screen.getByRole('button', { name: /save expense/i }));

    expect(onSaveExpense).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'Repairs',
        description: 'Sink faucet replacement',
        amount: 850,
      }),
    );

    await user.click(screen.getByRole('button', { name: /void expense/i }));
    await user.type(screen.getByLabelText(/reason/i), 'Entered twice');
    await user.click(screen.getByRole('button', { name: /confirm void/i }));

    expect(onVoidExpense).toHaveBeenCalledWith('e-1', 'Entered twice');
  });

  it('allows removing an existing receipt attachment when editing an expense', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      expenses: [
        {
          ...SAMPLE_EXPENSES[0],
          receiptPath: '11111111-1111-1111-1111-111111111111/receipt.pdf',
        },
      ],
      error: null,
    });
    const onSaveExpense = vi.fn().mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <LandlordExpensesPage
          loadData={loadData}
          onSaveExpense={onSaveExpense}
        />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Meralco January electricity'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    await user.click(screen.getByRole('button', { name: /remove receipt/i }));
    await user.click(screen.getByRole('button', { name: /save expense/i }));

    expect(onSaveExpense).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'e-1',
        receiptPath: null,
      }),
    );
  });
});
