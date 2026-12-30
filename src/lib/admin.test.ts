import { describe, expect, it } from 'vitest';
import {
  parseAdminLandlords,
  parsePlatformSummary,
  validateAnnouncementInput,
  validateSubscriptionActivation,
} from './admin';

describe('validateSubscriptionActivation', () => {
  it('rejects out-of-range months, negative amounts, or blank plan names', () => {
    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 0,
        planName: 'STANDARD',
        amount: 999,
      }),
    ).toBe('Duration must be between 1 and 36 months.');

    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 40,
        planName: 'STANDARD',
        amount: 999,
      }),
    ).toBe('Duration must be between 1 and 36 months.');

    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 1,
        planName: 'STANDARD',
        amount: -10,
      }),
    ).toBe('Amount cannot be negative.');

    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 1,
        planName: '   ',
        amount: 0,
      }),
    ).toBe('Plan name is required.');

    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 1,
        planName: 'STANDARD',
        amount: 10.999,
      }),
    ).toBe('Amount may have at most 2 decimal places.');

    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 1,
        planName: 'STANDARD',
        amount: 100,
        notes: 'x'.repeat(501),
      }),
    ).toBe('Notes must be 500 characters or fewer.');
  });

  it('accepts valid activation input', () => {
    expect(
      validateSubscriptionActivation({
        landlordId: 'lp-1',
        months: 3,
        planName: 'PRO',
        amount: 1499,
        referenceNumber: 'INV-2026-001',
      }),
    ).toBeNull();
  });
});

describe('validateAnnouncementInput', () => {
  it('rejects blank title or body and overly long inputs', () => {
    expect(validateAnnouncementInput({ title: '', body: 'Hello' })).toBe(
      'Title is required.',
    );
    expect(validateAnnouncementInput({ title: 'Notice', body: '  ' })).toBe(
      'Announcement message is required.',
    );
    expect(
      validateAnnouncementInput({ title: 'A'.repeat(161), body: 'Valid' }),
    ).toBe('Title must be 160 characters or fewer.');
  });

  it('accepts valid announcement payload', () => {
    expect(
      validateAnnouncementInput({
        title: 'Scheduled Maintenance',
        body: 'Maintenance starts at 2:00 AM PHT.',
      }),
    ).toBeNull();
  });
});

describe('parsePlatformSummary & parseAdminLandlords', () => {
  it('returns null for malformed summary payload and parses valid summary', () => {
    expect(parsePlatformSummary(null)).toBeNull();
    expect(
      parsePlatformSummary({
        total_landlords: 12,
        trial_subscriptions: 5,
        active_subscriptions: 4,
        expired_or_disabled_subscriptions: 3,
        total_properties: 18,
        total_rooms: 94,
        active_tenants: 67,
        total_revenue: 24500,
      }),
    ).toEqual({
      totalLandlords: 12,
      trialSubscriptions: 5,
      activeSubscriptions: 4,
      expiredOrDisabledSubscriptions: 3,
      totalProperties: 18,
      totalRooms: 94,
      activeTenants: 67,
      totalRevenue: 24500,
      transactionsByType: [],
    });
  });

  it('parses landlord monitoring rows cleanly', () => {
    const rows = parseAdminLandlords([
      {
        landlord_id: 'lp-1',
        user_id: 'u-1',
        business_name: 'Sunrise Dorm',
        owner_name: 'Ana Santos',
        owner_email: 'ana@example.com',
        account_status: 'ACTIVE',
        timezone: 'Asia/Manila',
        subscription_status: 'TRIAL',
        subscription_active: true,
        plan_name: 'TRIAL',
        trial_ends_at: '2027-01-30T00:00:00Z',
        current_period_ends_at: null,
        property_count: 2,
        room_count: 10,
        active_tenant_count: 7,
        created_at: '2026-12-30T00:00:00Z',
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      landlordId: 'lp-1',
      businessName: 'Sunrise Dorm',
      subscriptionStatus: 'TRIAL',
      subscriptionActive: true,
      propertyCount: 2,
      activeTenantCount: 7,
    });
  });
});
