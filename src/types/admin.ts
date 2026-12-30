import type {
  AccountStatus,
  Json,
  PlatformTransactionType,
  SubscriptionStatus,
  TenantStatus,
  UserRole,
} from './database';

export interface TransactionTypeSummary {
  readonly type: PlatformTransactionType;
  readonly count: number;
  readonly amount: number;
}

export interface PlatformSummary {
  readonly totalLandlords: number;
  readonly trialSubscriptions: number;
  readonly activeSubscriptions: number;
  readonly expiredOrDisabledSubscriptions: number;
  readonly totalProperties: number;
  readonly totalRooms: number;
  readonly activeTenants: number;
  readonly totalRevenue: number;
  readonly transactionsByType: readonly TransactionTypeSummary[];
}

export interface AdminLandlordRow {
  readonly landlordId: string;
  readonly userId: string;
  readonly businessName: string;
  readonly ownerName: string;
  readonly ownerEmail: string;
  readonly accountStatus: AccountStatus;
  readonly timezone: string;
  readonly subscriptionStatus: SubscriptionStatus;
  readonly subscriptionActive: boolean;
  readonly planName: string;
  readonly trialEndsAt: string | null;
  readonly currentPeriodEndsAt: string | null;
  readonly propertyCount: number;
  readonly roomCount: number;
  readonly activeTenantCount: number;
  readonly createdAt: string;
}

export interface SubscriptionActivationInput {
  readonly landlordId: string;
  readonly months: number;
  readonly planName: string;
  readonly amount: number;
  readonly referenceNumber?: string;
  readonly notes?: string;
}

export interface AdminPropertyRow {
  readonly id: string;
  readonly landlordId: string;
  readonly name: string;
  readonly address: string;
  readonly timezone: string;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export interface AdminTenantRow {
  readonly id: string;
  readonly landlordId: string;
  readonly fullName: string;
  readonly email: string;
  readonly status: TenantStatus;
  readonly monthlyRent: number;
  readonly moveInDate: string;
}

export interface AdminTransactionRow {
  readonly id: string;
  readonly landlordId: string;
  readonly amount: number;
  readonly currency: string;
  readonly transactionType: PlatformTransactionType;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly createdAt: string;
}

export interface AdminAnnouncementRow {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly targetRole: UserRole | null;
  readonly isPublished: boolean;
  readonly publishedAt: string | null;
  readonly expiresAt: string | null;
  readonly createdAt: string;
}

export interface AdminAuditLogRow {
  readonly id: string;
  readonly actorRole: UserRole | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly metadata: Json;
  readonly createdAt: string;
}
