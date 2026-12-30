import { describe, expect, it } from 'vitest';
import {
  computeAutoFifoAllocations,
  parseLandlordBills,
  parseLandlordPayments,
  validateBillCreateInput,
  validateRecordPaymentInput,
} from './billing';
import type { LandlordBillRow } from '../types/billing';

const SAMPLE_OPEN_BILLS: LandlordBillRow[] = [
  {
    id: 'b-2',
    tenantId: 't-1',
    tenantName: 'Ben Cruz',
    tenantEmail: 'ben@example.com',
    tenantStatus: 'ACTIVE',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    roomId: 'r-1',
    roomNumber: '101',
    billingPeriodStart: '2027-02-01',
    billingPeriodEnd: '2027-02-28',
    dueDate: '2027-02-05',
    baseRent: 3500,
    adjustments: 0,
    amountDue: 3500,
    amountPaid: 0,
    balance: 3500,
    status: 'UNPAID',
    effectiveStatus: 'UNPAID',
    daysOverdue: 0,
    notes: null,
    createdAt: '2027-02-01T00:00:00Z',
  },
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
    amountPaid: 1500,
    balance: 2000,
    status: 'PARTIAL',
    effectiveStatus: 'OVERDUE',
    daysOverdue: 10,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
  },
];

describe('validateBillCreateInput', () => {
  it('rejects non-positive net total, inverted periods, rollover dates, or >2 decimals', () => {
    expect(
      validateBillCreateInput({
        tenantId: 't-1',
        billingPeriodStart: '2027-02-01',
        billingPeriodEnd: '2027-01-31',
        dueDate: '2027-02-05',
        baseRent: 3500,
        adjustments: 0,
      }),
    ).toMatch(/end date/i);

    expect(
      validateBillCreateInput({
        tenantId: 't-1',
        billingPeriodStart: '2027-02-01',
        billingPeriodEnd: '2027-02-31',
        dueDate: '2027-02-05',
        baseRent: 3500,
        adjustments: 0,
      }),
    ).toMatch(/valid/i);

    expect(
      validateBillCreateInput({
        tenantId: 't-1',
        billingPeriodStart: '2027-01-01',
        billingPeriodEnd: '2027-01-31',
        dueDate: '2027-01-05',
        baseRent: 1000,
        adjustments: -1000,
      }),
    ).toMatch(/greater than 0/i);

    expect(
      validateBillCreateInput({
        tenantId: 't-1',
        billingPeriodStart: '2027-01-01',
        billingPeriodEnd: '2027-01-31',
        dueDate: '2027-01-05',
        baseRent: 2500.555,
        adjustments: 0,
      }),
    ).toMatch(/2 decimal/i);
  });

  it('accepts valid bills with IEEE-754 two-decimal values and negative discount adjustments', () => {
    expect(
      validateBillCreateInput({
        tenantId: 't-1',
        billingPeriodStart: '2027-01-01',
        billingPeriodEnd: '2027-01-31',
        dueDate: '2027-01-05',
        baseRent: 2500.55,
        adjustments: -100.25,
      }),
    ).toBeNull();
  });
});

describe('computeAutoFifoAllocations & validateRecordPaymentInput', () => {
  it('allocates oldest due bill first across multiple open bills without floating-point drift', () => {
    const allocs = computeAutoFifoAllocations(SAMPLE_OPEN_BILLS, 3250.55);
    expect(allocs).toEqual([
      { billId: 'b-1', amount: 2000 },
      { billId: 'b-2', amount: 1250.55 },
    ]);
  });

  it('rejects manual allocations that do not sum to payment amount or contain duplicate bills', () => {
    expect(
      validateRecordPaymentInput({
        tenantId: 't-1',
        amount: 2000,
        paymentDate: '2027-01-10',
        method: 'GCASH',
        allocations: [{ billId: 'b-1', amount: 1500 }],
      }),
    ).toMatch(/match/i);

    expect(
      validateRecordPaymentInput({
        tenantId: 't-1',
        amount: 2000,
        paymentDate: '2027-01-10',
        method: 'CASH',
        allocations: [
          { billId: 'b-1', amount: 1000 },
          { billId: 'b-1', amount: 1000 },
        ],
      }),
    ).toMatch(/duplicate/i);
  });
});

describe('parseLandlordBills & parseLandlordPayments', () => {
  it('parses bills and payments including reversals and nested allocations', () => {
    const bills = parseLandlordBills([
      {
        id: 'b-1',
        tenant_id: 't-1',
        tenant_name: 'Ben Cruz',
        tenant_email: 'ben@example.com',
        tenant_status: 'ACTIVE',
        property_id: 'p-1',
        property_name: 'Sunrise Dorm',
        room_id: 'r-1',
        room_number: '101',
        billing_period_start: '2027-01-01',
        billing_period_end: '2027-01-31',
        due_date: '2027-01-05',
        base_rent: 3500,
        adjustments: 250,
        amount_due: 3750,
        amount_paid: 1000,
        balance: 2750,
        status: 'PARTIAL',
        effective_status: 'OVERDUE',
        days_overdue: 5,
        notes: 'Includes water share',
        created_at: '2027-01-01T00:00:00Z',
      },
    ]);
    expect(bills).toHaveLength(1);
    expect(bills[0]).toMatchObject({
      id: 'b-1',
      effectiveStatus: 'OVERDUE',
      daysOverdue: 5,
      balance: 2750,
    });

    const payments = parseLandlordPayments([
      {
        id: 'pay-1',
        tenant_id: 't-1',
        tenant_name: 'Ben Cruz',
        amount: 1000,
        payment_date: '2027-01-06',
        method: 'GCASH',
        reference_number: 'GC-991',
        notes: null,
        is_reversal: false,
        reverses_payment_id: null,
        is_reversed: false,
        created_at: '2027-01-06T00:00:00Z',
        allocations: [
          {
            id: 'al-1',
            bill_id: 'b-1',
            billing_period_start: '2027-01-01',
            billing_period_end: '2027-01-31',
            due_date: '2027-01-05',
            amount_allocated: 1000,
          },
        ],
      },
    ]);
    expect(payments).toHaveLength(1);
    expect(payments[0].allocations).toHaveLength(1);
    expect(payments[0].allocations[0].amountAllocated).toBe(1000);
  });
});
