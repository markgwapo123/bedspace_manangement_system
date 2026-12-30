import { describe, expect, it } from 'vitest';
import {
  buildOperationalReportCsv,
  createSignedReceiptUrl,
  parseLandlordExpenses,
  parseOperationalReport,
  validateExpenseInput,
  validateReceiptFile,
} from './expensesReports';

describe('validateExpenseInput & validateReceiptFile', () => {
  it('validates category, description, amount decimals, and strict calendar dates', () => {
    expect(
      validateExpenseInput({
        category: '   ',
        description: 'Water bill',
        amount: 500,
        expenseDate: '2027-01-10',
      }),
    ).toMatch(/category/i);

    expect(
      validateExpenseInput({
        category: 'Utilities',
        description: 'Water bill',
        amount: 1200.555,
        expenseDate: '2027-01-10',
      }),
    ).toMatch(/2 decimal/i);

    expect(
      validateExpenseInput({
        category: 'Utilities',
        description: 'Water bill',
        amount: 1200.55,
        expenseDate: '2027-02-31',
      }),
    ).toMatch(/valid expense date/i);

    expect(
      validateExpenseInput({
        category: 'Utilities',
        description: 'Water bill',
        amount: 1200.55,
        expenseDate: '2027-01-10',
      }),
    ).toBeNull();
  });

  it('rejects unsupported receipt MIME types and files over 5 MB', () => {
    const exe = new File(['abc'], 'bad.exe', {
      type: 'application/x-msdownload',
    });
    expect(validateReceiptFile(exe)).toMatch(/jpeg, png, webp, or pdf/i);

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    expect(validateReceiptFile(big)).toMatch(/5 mb/i);

    const ok = new File(['pdf'], 'receipt.pdf', { type: 'application/pdf' });
    expect(validateReceiptFile(ok)).toBeNull();
  });
});

describe('expensesReports parsers & CSV export', () => {
  it('parses expenses, operational report, and neutralizes CSV formula injection', () => {
    const expenses = parseLandlordExpenses([
      {
        id: 'e-1',
        property_id: 'p-1',
        property_name: 'Sunrise Dorm',
        category: 'Utilities',
        description: 'January electricity bill',
        amount: 4250.5,
        expense_date: '2027-01-12',
        receipt_path: null,
        is_void: false,
        created_at: '2027-01-12T00:00:00Z',
        updated_at: '2027-01-12T00:00:00Z',
      },
    ]);
    expect(expenses).toHaveLength(1);
    expect(expenses[0].amount).toBe(4250.5);

    const report = parseOperationalReport({
      financial_summary: {
        rent_billed: 14000,
        rent_collected: 10500,
        total_expenses: 4250.5,
        net_income: 6249.5,
        collection_rate_pct: 75,
        outstanding_balance: 3500,
        overdue_balance: 3500,
      },
      occupancy_summary: {
        total_rooms: 4,
        occupied_rooms: 3,
        available_rooms: 1,
        full_rooms: 2,
        maintenance_rooms: 0,
        total_capacity: 10,
        active_tenants: 7,
        occupancy_rate_pct: 70,
      },
      monthly_trend: [
        {
          month: '2027-01',
          rent_billed: 14000,
          rent_collected: 10500,
          expenses: 4250.5,
          net_income: 6249.5,
        },
      ],
      expenses_by_category: [
        { category: 'Utilities', count: 1, total_amount: 4250.5 },
      ],
      property_breakdown: [
        {
          property_id: 'p-1',
          property_name: '=CMD|calc',
          active_tenants: 7,
          total_capacity: 10,
          rent_billed: 14000,
          rent_collected: 10500,
          outstanding_balance: 3500,
          expenses: 4250.5,
          net_income: 6249.5,
        },
      ],
      outstanding_tenants: [
        {
          tenant_id: 't-1',
          full_name: 'Ben Cruz',
          property_name: 'Sunrise Dorm',
          room_number: '101',
          open_bills: 1,
          overdue_bills: 1,
          outstanding_balance: 3500,
        },
      ],
    });

    expect(report).not.toBeNull();
    expect(report?.financialSummary.netIncome).toBe(6249.5);
    expect(report?.occupancySummary.occupancyRatePct).toBe(70);

    const csv = buildOperationalReportCsv(report!, '2027-01-01', '2027-01-31');
    expect(csv).toContain('2027-01,14000.00,10500.00,4250.50,6249.50');
    expect(csv).toContain("'=CMD|calc");
    expect(csv).not.toContain('\n=CMD|calc');

    // Neutralizes leading whitespace/LF formula injection and includes unallocated general expenses
    const spacedCsv = buildOperationalReportCsv(
      {
        ...report!,
        financialSummary: {
          ...report!.financialSummary,
          generalExpenses: 500,
        },
        propertyBreakdown: [
          {
            ...report!.propertyBreakdown[0],
            propertyName: '  =SUM(A1:A9)',
          },
        ],
      },
      '2027-01-01',
      '2027-01-31',
    );
    expect(spacedCsv).toContain("'  =SUM(A1:A9)");
    expect(spacedCsv).toContain('Portfolio-wide / General');
  });

  it('rejects malformed or traversal receipt paths before calling Storage', async () => {
    const res = await createSignedReceiptUrl('../other-landlord/secret.pdf');
    expect(res.url).toBeNull();
    expect(res.error).toMatch(/invalid receipt/i);
  });
});
