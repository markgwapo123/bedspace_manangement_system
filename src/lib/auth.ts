import type { Session } from '@supabase/supabase-js';
import type {
  AuthContextData,
  LandlordAuthSummary,
  LandlordRegistrationInput,
  TenantAuthSummary,
  UserProfile,
} from '../types/auth';
import type { AccountStatus, SubscriptionStatus, UserRole } from '../types/database';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_ROLES = new Set<UserRole>(['SUPER_ADMIN', 'LANDLORD', 'TENANT']);
const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>([
  'ACTIVE',
  'SUSPENDED',
  'DISABLED',
]);
const VALID_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>([
  'TRIAL',
  'ACTIVE',
  'EXPIRED',
  'DISABLED',
]);
const BLOCKED_REDIRECT_PATHS = new Set(['/login', '/register']);

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return '/admin';
    case 'LANDLORD':
      return '/landlord';
    case 'TENANT':
      return '/tenant';
  }
}

/**
 * Prevents open redirects by allowing only relative single-slash paths
 * and blocking auth loop destinations.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback: string,
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return fallback;
  }

  const pathnameOnly = trimmed
    .split(/[?#]/)[0]
    .toLowerCase()
    .replace(/\/+$/, '');
  if (BLOCKED_REDIRECT_PATHS.has(pathnameOnly)) {
    return fallback;
  }
  return trimmed;
}

export function resolveRoleRedirectPath(
  candidate: string | null | undefined,
  role: UserRole,
): string {
  const home = getRoleHomePath(role);
  const safe = sanitizeRedirectPath(candidate, home);
  const pathname = safe.split(/[?#]/)[0].toLowerCase();
  if (pathname === home || pathname.startsWith(`${home}/`)) {
    return safe;
  }
  return home;
}

export function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Manila';
  } catch {
    return 'Asia/Manila';
  }
}

export function validateLandlordRegistration(
  input: LandlordRegistrationInput,
): string | null {
  const fullName = input.fullName.trim();
  const businessName = input.businessName.trim();
  const phone = input.phone?.trim() ?? '';

  if (!fullName) return 'Full name is required.';
  if (fullName.length > 120) return 'Full name must be 120 characters or fewer.';
  if (!businessName) return 'Boarding house / business name is required.';
  if (businessName.length > 150) {
    return 'Business name must be 150 characters or fewer.';
  }
  if (phone.length > 40) return 'Contact number must be 40 characters or fewer.';
  const email = input.email.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address.';
  }
  if (input.password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (input.password !== input.confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function parseAuthContext(raw: unknown): AuthContextData | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const rawUser = root.user;
  if (!rawUser || typeof rawUser !== 'object') return null;

  const u = rawUser as Record<string, unknown>;
  if (
    typeof u.id !== 'string' ||
    typeof u.email !== 'string' ||
    typeof u.full_name !== 'string' ||
    typeof u.role !== 'string' ||
    !VALID_ROLES.has(u.role as UserRole) ||
    typeof u.account_status !== 'string' ||
    !VALID_ACCOUNT_STATUSES.has(u.account_status as AccountStatus)
  ) {
    return null;
  }

  const user: UserProfile = {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    phone: typeof u.phone === 'string' ? u.phone : null,
    role: u.role as UserRole,
    accountStatus: u.account_status as AccountStatus,
  };

  let landlord: LandlordAuthSummary | null = null;
  if (root.landlord && typeof root.landlord === 'object') {
    const lp = root.landlord as Record<string, unknown>;
    if (
      typeof lp.id === 'string' &&
      typeof lp.business_name === 'string' &&
      typeof lp.timezone === 'string' &&
      typeof lp.subscription_status === 'string' &&
      VALID_SUBSCRIPTION_STATUSES.has(
        lp.subscription_status as SubscriptionStatus,
      ) &&
      typeof lp.subscription_active === 'boolean' &&
      typeof lp.trial_ends_at === 'string'
    ) {
      landlord = {
        id: lp.id,
        businessName: lp.business_name,
        timezone: lp.timezone,
        subscriptionStatus: lp.subscription_status as SubscriptionStatus,
        subscriptionActive: lp.subscription_active,
        trialEndsAt: lp.trial_ends_at,
        currentPeriodEndsAt:
          typeof lp.current_period_ends_at === 'string'
            ? lp.current_period_ends_at
            : null,
      };
    }
  }

  let tenant: TenantAuthSummary | null = null;
  if (root.tenant && typeof root.tenant === 'object') {
    const t = root.tenant as Record<string, unknown>;
    if (typeof t.has_active_landlord_subscription === 'boolean') {
      tenant = {
        activeTenantId:
          typeof t.active_tenant_id === 'string' ? t.active_tenant_id : null,
        hasActiveLandlordSubscription: t.has_active_landlord_subscription,
      };
    }
  }

  return { user, landlord, tenant };
}

export async function fetchMyAuthContext(): Promise<{
  data: AuthContextData | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      data: null,
      error: 'Supabase is not configured. Check System Status to finish setup.',
    };
  }

  try {
    const { data, error } = await client.rpc('get_my_auth_context');
    if (error) {
      return { data: null, error: toSafeErrorMessage(error) };
    }
    return { data: parseAuthContext(data), error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<{ session: Session | null; error: string | null }> {
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !password) {
    return { session: null, error: 'Email and password are required.' };
  }

  const client = getSupabaseClient();
  if (!client) {
    return {
      session: null,
      error: 'Supabase is not configured. Check System Status to finish setup.',
    };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });
    if (error) {
      return { session: null, error: toSafeErrorMessage(error) };
    }
    Promise.resolve(client.rpc('touch_last_login')).catch(() => {});
    return { session: data.session, error: null };
  } catch (error) {
    return { session: null, error: toSafeErrorMessage(error) };
  }
}

export async function provisionLandlordProfile(params: {
  fullName: string;
  businessName: string;
  phone?: string;
  timezone?: string;
}): Promise<{ data: AuthContextData | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      data: null,
      error: 'Supabase is not configured. Check System Status to finish setup.',
    };
  }

  try {
    const { data, error } = await client.rpc('register_landlord_profile', {
      p_full_name: params.fullName.trim(),
      p_business_name: params.businessName.trim(),
      p_phone: params.phone?.trim() || null,
      p_timezone: params.timezone || detectBrowserTimezone(),
    });
    if (error) {
      return { data: null, error: toSafeErrorMessage(error) };
    }
    return { data: parseAuthContext(data), error: null };
  } catch (error) {
    return { data: null, error: toSafeErrorMessage(error) };
  }
}

export async function registerLandlordAccount(
  input: LandlordRegistrationInput,
): Promise<{
  needsEmailConfirmation: boolean;
  authContext: AuthContextData | null;
  error: string | null;
}> {
  const validationError = validateLandlordRegistration(input);
  if (validationError) {
    return {
      needsEmailConfirmation: false,
      authContext: null,
      error: validationError,
    };
  }

  const client = getSupabaseClient();
  if (!client) {
    return {
      needsEmailConfirmation: false,
      authContext: null,
      error: 'Supabase is not configured. Check System Status to finish setup.',
    };
  }

  const timezone = input.timezone || detectBrowserTimezone();
  const fullName = input.fullName.trim();
  const businessName = input.businessName.trim();
  const phone = input.phone?.trim() || null;

  try {
    const { data, error } = await client.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        data: {
          signup_intent: 'LANDLORD',
          full_name: fullName,
          business_name: businessName,
          phone,
          timezone,
        },
      },
    });

    if (error) {
      return {
        needsEmailConfirmation: false,
        authContext: null,
        error: toSafeErrorMessage(error),
      };
    }

    if (!data.session) {
      return {
        needsEmailConfirmation: true,
        authContext: null,
        error: null,
      };
    }

    const provisioned = await provisionLandlordProfile({
      fullName,
      businessName,
      phone: phone ?? undefined,
      timezone,
    });

    return {
      needsEmailConfirmation: false,
      authContext: provisioned.data,
      error: provisioned.error,
    };
  } catch (error) {
    return {
      needsEmailConfirmation: false,
      authContext: null,
      error: toSafeErrorMessage(error),
    };
  }
}

export async function signOutAccount(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}
