import { describe, expect, it, vi } from 'vitest';
import {
  activateNewTenantAccount,
  buildActivationUrl,
  parseInvitationPreview,
  parseLandlordTenants,
  validateTenantCreateInput,
} from './tenants';

describe('validateTenantCreateInput', () => {
  it('rejects missing required fields, bad email, invalid due day, or invalid 2-decimal amounts', () => {
    expect(
      validateTenantCreateInput({
        fullName: '',
        email: 'ben@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-12-30',
        monthlyRent: 3500,
        securityDeposit: 3500,
      }),
    ).toBe('Tenant full name is required.');

    expect(
      validateTenantCreateInput({
        fullName: 'Ben Cruz',
        email: 'not-email',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-12-30',
        monthlyRent: 3500,
        securityDeposit: 3500,
      }),
    ).toBe('Enter a valid tenant email address.');

    expect(
      validateTenantCreateInput({
        fullName: 'Ben Cruz',
        email: 'ben@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-12-30',
        rentDueDay: 32,
        monthlyRent: 3500,
        securityDeposit: 0,
      }),
    ).toBe('Rent due day must be between 1 and 31.');

    expect(
      validateTenantCreateInput({
        fullName: 'Ben Cruz',
        email: 'ben@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-12-30',
        monthlyRent: 3500.555,
        securityDeposit: 0,
      }),
    ).toBe('Monthly rent may have at most 2 decimal places.');
  });

  it('accepts valid tenant input including IEEE-754 two-decimal rent like 2500.55', () => {
    expect(
      validateTenantCreateInput({
        fullName: 'Ben Cruz',
        email: 'ben@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-12-30',
        rentDueDay: 5,
        monthlyRent: 2500.55,
        securityDeposit: 5000,
      }),
    ).toBeNull();
  });
  it('rejects impossible rollover calendar dates like 2026-02-31', () => {
    expect(
      validateTenantCreateInput({
        fullName: 'Ben Cruz',
        email: 'ben@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
        moveInDate: '2026-02-31',
        monthlyRent: 3500,
        securityDeposit: 0,
      }),
    ).toBe('Enter a valid move-in date.');
  });

  it('detects obfuscated existing-account signUp and tags signup_intent as TENANT', async () => {
    const signUp = vi.fn().mockResolvedValue({
      data: { user: { id: 'u-1', identities: [] }, session: null },
      error: null,
    });
    const fakeClient = {
      auth: { signUp },
      rpc: vi.fn(),
    } as unknown as Parameters<typeof activateNewTenantAccount>[1];

    const res = await activateNewTenantAccount(
      {
        token: 'a'.repeat(64),
        email: 'returning@example.com',
        password: 'password123',
      },
      fakeClient,
    );

    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: { signup_intent: 'TENANT' },
        }),
      }),
    );
    expect(res.needsEmailConfirmation).toBe(false);
    expect(res.error).toMatch(/already exists/i);
  });
});

describe('buildActivationUrl & parsers', () => {
  it('builds a clean URL-encoded activation link', () => {
    expect(buildActivationUrl('abc123token', 'https://boardmate.app')).toBe(
      'https://boardmate.app/activate?token=abc123token',
    );
  });

  it('parses valid and invalid invitation previews cleanly', () => {
    expect(parseInvitationPreview({ valid: false })).toEqual({ valid: false });
    expect(
      parseInvitationPreview({
        valid: true,
        tenant_name: 'Ben Cruz',
        email: 'ben@example.com',
        property_name: 'Sunrise Dorm',
        room_number: '101',
        expires_at: '2027-01-02T00:00:00Z',
      }),
    ).toEqual({
      valid: true,
      tenantName: 'Ben Cruz',
      email: 'ben@example.com',
      propertyName: 'Sunrise Dorm',
      roomNumber: '101',
      expiresAt: '2027-01-02T00:00:00Z',
    });
  });

  it('parses landlord tenant list rows without exposing token_hash', () => {
    const rows = parseLandlordTenants([
      {
        id: 't-1',
        property_id: 'p-1',
        property_name: 'Sunrise Dorm',
        room_id: 'r-1',
        room_number: '101',
        room_type: 'Bedspace',
        full_name: 'Ben Cruz',
        email: 'ben@example.com',
        phone: '09171234567',
        address: 'Quezon City',
        emergency_contact: 'Maria Cruz',
        status: 'PENDING_INVITE',
        move_in_date: '2026-12-30',
        move_out_date: null,
        rent_due_day: 5,
        monthly_rent: 3500,
        security_deposit: 3500,
        outstanding_balance: 0,
        latest_invitation_id: 'inv-1',
        latest_invitation_status: 'PENDING',
        latest_invitation_expires_at: '2027-01-02T00:00:00Z',
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 't-1',
      fullName: 'Ben Cruz',
      status: 'PENDING_INVITE',
      latestInvitationStatus: 'PENDING',
    });
  });
});
