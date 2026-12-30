import type {
  AccountStatus,
  SubscriptionStatus,
  UserRole,
} from './database';

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly phone: string | null;
  readonly role: UserRole;
  readonly accountStatus: AccountStatus;
}

export interface LandlordAuthSummary {
  readonly id: string;
  readonly businessName: string;
  readonly timezone: string;
  readonly subscriptionStatus: SubscriptionStatus;
  readonly subscriptionActive: boolean;
  readonly trialEndsAt: string;
  readonly currentPeriodEndsAt: string | null;
}

export interface TenantAuthSummary {
  readonly activeTenantId: string | null;
  readonly hasActiveLandlordSubscription: boolean;
}

export interface AuthContextData {
  readonly user: UserProfile;
  readonly landlord: LandlordAuthSummary | null;
  readonly tenant: TenantAuthSummary | null;
}

export interface LandlordRegistrationInput {
  readonly fullName: string;
  readonly businessName: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
  readonly phone?: string;
  readonly timezone?: string;
}
