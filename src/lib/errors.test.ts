import { describe, expect, it } from 'vitest';
import { toSafeErrorMessage } from './errors';

describe('toSafeErrorMessage', () => {
  it('never leaks raw SQL, Postgres codes, stack traces, or tokens', () => {
    const rawDbError = new Error(
      'ERROR 42P01: relation "public.users" does not exist at postgres://admin:secret@db.host/app',
    );
    const message = toSafeErrorMessage(rawDbError);

    expect(message).not.toContain('42P01');
    expect(message).not.toContain('public.users');
    expect(message).not.toContain('postgres://');
    expect(message).not.toContain('secret');
    expect(message).toBe('Something went wrong. Please try again later.');
  });

  it('returns a friendly connectivity message for network failures', () => {
    expect(toSafeErrorMessage(new TypeError('Failed to fetch'))).toBe(
      'Unable to reach the server. Please check your connection and try again.',
    );
  });

  it('returns a friendly timeout message for aborted requests', () => {
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    expect(toSafeErrorMessage(abortErr)).toBe(
      'The request timed out. Please try again.',
    );
  });

  it('handles non-Error objects and null safely', () => {
    expect(
      toSafeErrorMessage({ code: 'PGRST301', message: 'JWT expired eyJhbGciOi' }),
    ).toBe('Authentication failed. Please sign in and try again.');
    expect(toSafeErrorMessage(null)).toBe(
      'Something went wrong. Please try again later.',
    );
  });

  it('maps password update errors to clear safe messages without leaking internals', () => {
    expect(
      toSafeErrorMessage({ code: 'same_password', message: 'New password should be different' }),
    ).toBe('New password must be different from your current password.');
    expect(
      toSafeErrorMessage({ code: 'weak_password', message: 'Password is too weak' }),
    ).toBe('Password is too weak. Choose a stronger password.');
  });

  it('maps Phase 07 tenant and invitation SQL errors to clear safe messages', () => {
    expect(
      toSafeErrorMessage({ message: 'Move-out date cannot be earlier than move-in date' }),
    ).toBe('Move-out date cannot be earlier than the move-in date.');
    expect(
      toSafeErrorMessage({ message: 'Selected room is unavailable or under maintenance' }),
    ).toBe('The selected room is unavailable or currently under maintenance.');
    expect(
      toSafeErrorMessage({ message: 'Email address must be verified before accepting this invitation' }),
    ).toBe('Please verify your email address before accepting this invitation.');
  });

  it('maps Phase 08 billing and payment SQL errors to clear safe messages', () => {
    expect(toSafeErrorMessage({ message: 'Bill not found' })).toBe(
      'The requested bill could not be found.',
    );
    expect(toSafeErrorMessage({ message: 'Payment not found' })).toBe(
      'The requested payment could not be found.',
    );
    expect(
      toSafeErrorMessage({ message: 'Payment amount exceeds tenant total open balance' }),
    ).toBe('Payment amount exceeds the open bill balance.');
    expect(
      toSafeErrorMessage({ message: 'Payment has already been reversed' }),
    ).toBe('This payment has already been reversed or cannot be reversed.');
  });

  it('maps tenant notification read-only errors without mentioning contact details', () => {
    expect(
      toSafeErrorMessage({
        message: 'Notification updates are unavailable while in read-only mode',
      }),
    ).toBe('Notifications cannot be updated while your account is in read-only mode.');
  });
});
