import { describe, expect, it } from 'vitest';
import {
  parseLandlordNotifications,
  parseReminderRunSummary,
  parseTenantNotifications,
  validateManualAlertInput,
} from './notifications';

describe('validateManualAlertInput', () => {
  it('validates tenant selection, non-empty title/message, and length bounds', () => {
    expect(
      validateManualAlertInput({ tenantId: '', title: 'Hi', message: 'Pay rent' }),
    ).toMatch(/tenant/i);
    expect(
      validateManualAlertInput({ tenantId: 't-1', title: '   ', message: 'Pay rent' }),
    ).toMatch(/title/i);
    expect(
      validateManualAlertInput({
        tenantId: 't-1',
        title: 'x'.repeat(121),
        message: 'Pay rent',
      }),
    ).toMatch(/120 characters/i);
    expect(
      validateManualAlertInput({ tenantId: 't-1', title: 'Reminder', message: '' }),
    ).toMatch(/message/i);
    expect(
      validateManualAlertInput({
        tenantId: 't-1',
        title: 'Reminder',
        message: 'm'.repeat(1001),
      }),
    ).toMatch(/1000 characters/i);
    expect(
      validateManualAlertInput({
        tenantId: 't-1',
        title: 'Rent Due Reminder',
        message: 'Please settle your January rent by Friday.',
      }),
    ).toBeNull();
  });
});

describe('notifications parsers', () => {
  it('parses landlord notifications, tenant notifications, and reminder sweep summaries', () => {
    const landlordRows = parseLandlordNotifications([
      {
        id: 'n-1',
        tenant_id: 't-1',
        tenant_name: 'Ben Cruz',
        property_name: 'Sunrise Dorm',
        room_number: '101',
        bill_id: 'b-1',
        bill_due_date: '2027-01-05',
        bill_balance: 3500,
        type: 'UPCOMING_5D',
        title: 'Rent Due in 5 Days',
        message: 'Your rent of ₱3,500.00 is due on 2027-01-05.',
        status: 'SENT',
        sent_at: '2026-12-31T00:00:00Z',
        read_at: null,
        created_at: '2026-12-31T00:00:00Z',
      },
    ]);
    expect(landlordRows).toHaveLength(1);
    expect(landlordRows[0]).toMatchObject({
      id: 'n-1',
      tenantName: 'Ben Cruz',
      type: 'UPCOMING_5D',
      billBalance: 3500,
    });

    const tenantRows = parseTenantNotifications([
      {
        id: 'n-2',
        property_name: 'Sunrise Dorm',
        bill_id: 'b-1',
        bill_due_date: '2027-01-05',
        bill_balance: 3500,
        type: 'MANUAL_ALERT',
        title: 'Friendly Reminder',
        message: 'Please settle rent via GCash.',
        sent_at: '2027-01-02T00:00:00Z',
        read_at: null,
        created_at: '2027-01-02T00:00:00Z',
      },
    ]);
    expect(tenantRows).toHaveLength(1);
    expect(tenantRows[0].propertyName).toBe('Sunrise Dorm');

    const runSummary = parseReminderRunSummary({
      upcoming_5d_sent: 2,
      due_today_sent: 1,
      overdue_daily_sent: 3,
      bills_marked_overdue: 1,
    });
    expect(runSummary).toEqual({
      upcoming5dSent: 2,
      dueTodaySent: 1,
      overdueDailySent: 3,
      billsMarkedOverdue: 1,
    });
  });
});
