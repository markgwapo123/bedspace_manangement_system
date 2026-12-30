import { describe, expect, it } from 'vitest';
import {
  getRoleHomePath,
  parseAuthContext,
  sanitizeRedirectPath,
  validateLandlordRegistration,
} from './auth';

describe('sanitizeRedirectPath', () => {
  it('allows clean internal paths', () => {
    expect(sanitizeRedirectPath('/landlord/properties', '/landlord')).toBe(
      '/landlord/properties',
    );
    expect(sanitizeRedirectPath('/tenant/rent?tab=unpaid', '/tenant')).toBe(
      '/tenant/rent?tab=unpaid',
    );
  });

  it('blocks external URLs, protocol-relative URLs, backslashes, and auth loop routes', () => {
    expect(sanitizeRedirectPath('https://evil.example/phish', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('//evil.example/phish', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/\\evil.example', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('javascript:alert(1)', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/login', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/LOGIN', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/login/', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/register/', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/landlord\x00/evil', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath('/register', '/landlord')).toBe('/landlord');
    expect(sanitizeRedirectPath(undefined, '/tenant')).toBe('/tenant');
  });
});

describe('getRoleHomePath', () => {
  it('maps each role to its isolated portal prefix', () => {
    expect(getRoleHomePath('SUPER_ADMIN')).toBe('/admin');
    expect(getRoleHomePath('LANDLORD')).toBe('/landlord');
    expect(getRoleHomePath('TENANT')).toBe('/tenant');
  });
});

describe('validateLandlordRegistration', () => {
  it('rejects weak passwords, mismatched confirmation, or missing fields', () => {
    expect(
      validateLandlordRegistration({
        fullName: '',
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        password: 'password123',
        confirmPassword: 'password123',
      }),
    ).toBe('Full name is required.');

    expect(
      validateLandlordRegistration({
        fullName: 'Ana Santos',
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        password: 'short',
        confirmPassword: 'short',
      }),
    ).toBe('Password must be at least 8 characters.');

    expect(
      validateLandlordRegistration({
        fullName: 'Ana Santos',
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        password: 'password123',
        confirmPassword: 'password999',
      }),
    ).toBe('Passwords do not match.');

    expect(
      validateLandlordRegistration({
        fullName: 'A'.repeat(121),
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        password: 'password123',
        confirmPassword: 'password123',
      }),
    ).toBe('Full name must be 120 characters or fewer.');

    expect(
      validateLandlordRegistration({
        fullName: 'Ana Santos',
        businessName: 'B'.repeat(151),
        email: 'owner@example.com',
        password: 'password123',
        confirmPassword: 'password123',
      }),
    ).toBe('Business name must be 150 characters or fewer.');

    expect(
      validateLandlordRegistration({
        fullName: 'Ana Santos',
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        phone: '9'.repeat(41),
        password: 'password123',
        confirmPassword: 'password123',
      }),
    ).toBe('Contact number must be 40 characters or fewer.');
  });

  it('accepts valid landlord registration input', () => {
    expect(
      validateLandlordRegistration({
        fullName: 'Ana Santos',
        businessName: 'Sunrise Dorm',
        email: 'owner@example.com',
        password: 'strongpassword1',
        confirmPassword: 'strongpassword1',
      }),
    ).toBeNull();
  });
});

describe('parseAuthContext', () => {
  it('returns null for null or malformed RPC payloads', () => {
    expect(parseAuthContext(null)).toBeNull();
    expect(parseAuthContext({ role: 'UNKNOWN' })).toBeNull();
  });

  it('parses a valid landlord auth context payload', () => {
    const parsed = parseAuthContext({
      user: {
        id: 'u-1',
        email: 'owner@example.com',
        full_name: 'Ana Santos',
        phone: '09171234567',
        role: 'LANDLORD',
        account_status: 'ACTIVE',
      },
      landlord: {
        id: 'lp-1',
        business_name: 'Sunrise Dorm',
        timezone: 'Asia/Manila',
        subscription_status: 'TRIAL',
        subscription_active: true,
        trial_ends_at: '2027-01-30T00:00:00Z',
        current_period_ends_at: null,
      },
      tenant: null,
    });

    expect(parsed?.user.role).toBe('LANDLORD');
    expect(parsed?.landlord?.subscriptionActive).toBe(true);
    expect(parsed?.landlord?.businessName).toBe('Sunrise Dorm');
  });
});
