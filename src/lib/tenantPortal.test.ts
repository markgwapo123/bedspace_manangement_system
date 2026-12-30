import { describe, expect, it } from 'vitest';
import {
  parseTenantBills,
  parseTenantOverview,
  parseTenantPayments,
  validateTenantProfileUpdateInput,
} from './tenantPortal';

describe('validateTenantProfileUpdateInput', () => {
  it('enforces max lengths on permitted tenant contact fields', () => {
    expect(
      validateTenantProfileUpdateInput({ phone: '1'.repeat(41) }),
    ).toMatch(/40 characters/i);
    expect(
      validateTenantProfileUpdateInput({ address: 'a'.repeat(301) }),
    ).toMatch(/300 characters/i);
    expect(
      validateTenantProfileUpdateInput({ emergencyContact: 'e'.repeat(201) }),
    ).toMatch(/200 characters/i);
    expect(
      validateTenantProfileUpdateInput({
        phone: '09171234567',
        address: 'Quezon City',
        emergencyContact: 'Maria Cruz - 09170000000',
      }),
    ).toBeNull();
  });
});

describe('tenantPortal parsers', () => {
  it('parses tenant overview with active tenancy, next due bill, and recent notifications', () => {
    const overview = parseTenantOverview({
      profile: {
        full_name: 'Ben Cruz',
        email: 'ben@example.com',
        phone: '09171234567',
        account_status: 'ACTIVE',
      },
      active_tenancy: {
        tenant_id: 't-1',
        status: 'ACTIVE',
        move_in_date: '2026-12-01',
        rent_due_day: 5,
        monthly_rent: 3500,
        security_deposit: 3500,
        phone: '09171234567',
        address: 'Quezon City',
        emergency_contact: 'Maria Cruz',
        landlord_subscription_active: true,
        property: {
          id: 'p-1',
          name: 'Sunrise Dorm',
          address: '123 Katipunan Ave',
          description: 'Clean and quiet boarding house',
          contact_phone: '09179998888',
          contact_email: 'desk@sunrisedorm.ph',
          timezone: 'Asia/Manila',
        },
        room: {
          id: 'r-1',
          room_number: '101',
          room_type: 'Bedspace',
          capacity: 4,
          monthly_rate: 3500,
          description: 'Lower bunk near window',
        },
      },
      summary: {
        total_billed: 7000,
        total_paid: 3500,
        outstanding_balance: 3500,
        overdue_bills: 1,
        open_bills: 1,
        unread_notifications: 2,
      },
      next_due_bill: {
        id: 'b-2',
        property_name: 'Sunrise Dorm',
        room_number: '101',
        billing_period_start: '2027-01-01',
        billing_period_end: '2027-01-31',
        due_date: '2027-01-05',
        base_rent: 3500,
        adjustments: 0,
        amount_due: 3500,
        amount_paid: 0,
        balance: 3500,
        status: 'OVERDUE',
        effective_status: 'OVERDUE',
        days_overdue: 4,
        notes: null,
        created_at: '2027-01-01T00:00:00Z',
      },
      recent_notifications: [
        {
          id: 'n-1',
          type: 'OVERDUE_DAILY',
          title: 'Rent Overdue',
          message: 'Your January rent is 4 days overdue.',
          read_at: null,
          created_at: '2027-01-09T00:00:00Z',
        },
      ],
    });

    expect(overview).not.toBeNull();
    expect(overview?.activeTenancy?.property.name).toBe('Sunrise Dorm');
    expect(overview?.activeTenancy?.room?.roomNumber).toBe('101');
    expect(overview?.summary.outstandingBalance).toBe(3500);
    expect(overview?.nextDueBill?.daysOverdue).toBe(4);
    expect(overview?.recentNotifications).toHaveLength(1);
  });

  it('parses tenant bills and payments cleanly', () => {
    const bills = parseTenantBills([
      {
        id: 'b-1',
        property_name: 'Sunrise Dorm',
        room_number: '101',
        billing_period_start: '2027-01-01',
        billing_period_end: '2027-01-31',
        due_date: '2027-01-05',
        base_rent: 3500,
        adjustments: 150,
        amount_due: 3650,
        amount_paid: 1000,
        balance: 2650,
        status: 'PARTIAL',
        effective_status: 'PARTIAL',
        days_overdue: 0,
        notes: 'Water share',
        created_at: '2027-01-01T00:00:00Z',
      },
    ]);
    expect(bills).toHaveLength(1);
    expect(bills[0].balance).toBe(2650);

    const payments = parseTenantPayments([
      {
        id: 'pay-1',
        amount: 1000,
        payment_date: '2027-01-03',
        method: 'GCASH',
        reference_number: 'GC-777',
        notes: null,
        is_reversal: false,
        reverses_payment_id: null,
        is_reversed: false,
        created_at: '2027-01-03T00:00:00Z',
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
    expect(payments[0].allocations[0].amountAllocated).toBe(1000);
  });
});
