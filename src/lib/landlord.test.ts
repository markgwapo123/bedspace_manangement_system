import { describe, expect, it } from 'vitest';
import {
  formatDateInTimezone,
  getSubscriptionCountdown,
  parseLandlordDashboardSummary,
  validateLandlordProfileInput,
  validatePasswordChange,
} from './landlord';

describe('validateLandlordProfileInput', () => {
  it('rejects blank business name, invalid email, overly long values, or blank timezone', () => {
    expect(
      validateLandlordProfileInput({
        businessName: '   ',
        timezone: 'Asia/Manila',
      }),
    ).toBe('Boarding house / business name is required.');

    expect(
      validateLandlordProfileInput({
        businessName: 'Sunrise Dorm',
        contactEmail: 'not-an-email',
        timezone: 'Asia/Manila',
      }),
    ).toBe('Enter a valid contact email address.');

    expect(
      validateLandlordProfileInput({
        businessName: 'Sunrise Dorm',
        contactPhone: '9'.repeat(41),
        timezone: 'Asia/Manila',
      }),
    ).toBe('Contact number must be 40 characters or fewer.');

    expect(
      validateLandlordProfileInput({
        businessName: 'Sunrise Dorm',
        timezone: '',
      }),
    ).toBe('Timezone is required.');
  });

  it('accepts valid landlord business profile', () => {
    expect(
      validateLandlordProfileInput({
        businessName: 'Sunrise Dorm',
        contactEmail: 'hello@sunrisedorm.ph',
        contactPhone: '+63 917 123 4567',
        address: '123 Katipunan Ave, Quezon City',
        timezone: 'Asia/Manila',
      }),
    ).toBeNull();
  });
});

describe('validatePasswordChange', () => {
  it('enforces minimum 8 chars, non-whitespace, max 128 chars, and confirmation match', () => {
    expect(validatePasswordChange('short', 'short')).toBe(
      'New password must be at least 8 characters.',
    );
    expect(validatePasswordChange('        ', '        ')).toBe(
      'New password cannot be blank spaces.',
    );
    expect(validatePasswordChange('a'.repeat(129), 'a'.repeat(129))).toBe(
      'New password must be 128 characters or fewer.',
    );
    expect(validatePasswordChange('password123', 'password999')).toBe(
      'Passwords do not match.',
    );
    expect(validatePasswordChange('password123', 'password123')).toBeNull();
  });
});

describe('formatDateInTimezone', () => {
  it('formats dates in the specified IANA timezone without crashing on invalid zones', () => {
    // 2026-12-31T20:00:00Z is Jan 1, 2027 in Asia/Manila (UTC+8)
    const manila = formatDateInTimezone('2026-12-31T20:00:00Z', 'Asia/Manila');
    expect(manila).toContain('2027');
    expect(formatDateInTimezone('2026-12-31T20:00:00Z', 'Invalid/Zone')).toBeTruthy();
  });
});

describe('getSubscriptionCountdown', () => {
  const now = new Date('2026-12-30T12:00:00Z');

  it('computes days remaining for active trial and active paid subscriptions', () => {
    const trial = getSubscriptionCountdown(
      {
        status: 'TRIAL',
        active: true,
        trialEndsAt: '2027-01-10T12:00:00Z',
        currentPeriodEndsAt: null,
      },
      now,
    );
    expect(trial).toMatchObject({ expired: false, daysRemaining: 11 });

    const paid = getSubscriptionCountdown(
      {
        status: 'ACTIVE',
        active: true,
        trialEndsAt: '2026-12-01T00:00:00Z',
        currentPeriodEndsAt: '2027-02-01T12:00:00Z',
      },
      now,
    );
    expect(paid).toMatchObject({ expired: false, daysRemaining: 33 });
  });

  it('marks expired/disabled subscriptions clearly', () => {
    const expired = getSubscriptionCountdown(
      {
        status: 'TRIAL',
        active: false,
        trialEndsAt: '2026-12-20T12:00:00Z',
        currentPeriodEndsAt: null,
      },
      now,
    );
    expect(expired.expired).toBe(true);
    expect(expired.daysRemaining).toBe(0);
  });
});

describe('parseLandlordDashboardSummary', () => {
  it('returns null for malformed data and parses valid summary payload', () => {
    expect(parseLandlordDashboardSummary(null)).toBeNull();
    expect(
      parseLandlordDashboardSummary({
        total_properties: 2,
        total_rooms: 12,
        occupied_rooms: 9,
        available_rooms: 2,
        full_rooms: 5,
        maintenance_rooms: 1,
        active_tenants: 14,
        paid_bills: 10,
        partial_bills: 2,
        unpaid_bills: 1,
        overdue_bills: 1,
        total_rent_collected: 45000,
        outstanding_balance: 8500,
      }),
    ).toEqual({
      totalProperties: 2,
      totalRooms: 12,
      occupiedRooms: 9,
      availableRooms: 2,
      fullRooms: 5,
      maintenanceRooms: 1,
      activeTenants: 14,
      paidBills: 10,
      partialBills: 2,
      unpaidBills: 1,
      overdueBills: 1,
      totalRentCollected: 45000,
      outstandingBalance: 8500,
    });
  });
});
