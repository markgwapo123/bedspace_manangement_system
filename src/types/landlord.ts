import type {
  PlatformTransactionType,
  SubscriptionStatus,
} from './database';

export interface LandlordDashboardSummary {
  readonly totalProperties: number;
  readonly totalRooms: number;
  readonly occupiedRooms: number;
  readonly availableRooms: number;
  readonly fullRooms: number;
  readonly maintenanceRooms: number;
  readonly activeTenants: number;
  readonly paidBills: number;
  readonly partialBills: number;
  readonly unpaidBills: number;
  readonly overdueBills: number;
  readonly totalRentCollected: number;
  readonly outstandingBalance: number;
}

export interface LandlordProfileRecord {
  readonly id: string;
  readonly businessName: string;
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly address: string | null;
  readonly timezone: string;
}

export interface LandlordProfileInput {
  readonly businessName: string;
  readonly contactEmail?: string;
  readonly contactPhone?: string;
  readonly address?: string;
  readonly timezone: string;
}

export interface LandlordSubscriptionDetails {
  readonly id: string;
  readonly planName: string;
  readonly status: SubscriptionStatus;
  readonly trialStartsAt: string;
  readonly trialEndsAt: string;
  readonly currentPeriodStartsAt: string | null;
  readonly currentPeriodEndsAt: string | null;
  readonly notes: string | null;
}

export interface LandlordTransactionRecord {
  readonly id: string;
  readonly amount: number;
  readonly currency: string;
  readonly transactionType: PlatformTransactionType;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly createdAt: string;
}

export interface PublishedAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly publishedAt: string | null;
}
