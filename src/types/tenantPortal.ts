import type { PaymentAllocationDetail } from './billing';
import type {
  AccountStatus,
  BillStatus,
  NotificationType,
  PaymentMethod,
  TenantStatus,
} from './database';

export interface TenantPropertyView {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly description: string | null;
  readonly contactPhone: string | null;
  readonly contactEmail: string | null;
  readonly timezone: string;
}

export interface TenantRoomView {
  readonly id: string;
  readonly roomNumber: string;
  readonly roomType: string;
  readonly capacity: number;
  readonly monthlyRate: number;
  readonly description: string | null;
}

export interface TenantActiveTenancy {
  readonly tenantId: string;
  readonly status: TenantStatus;
  readonly moveInDate: string;
  readonly rentDueDay: number | null;
  readonly monthlyRent: number;
  readonly securityDeposit: number;
  readonly phone: string | null;
  readonly address: string | null;
  readonly emergencyContact: string | null;
  readonly landlordSubscriptionActive: boolean;
  readonly property: TenantPropertyView;
  readonly room: TenantRoomView | null;
}

export interface TenantBillRow {
  readonly id: string;
  readonly propertyName: string;
  readonly roomNumber: string;
  readonly billingPeriodStart: string;
  readonly billingPeriodEnd: string;
  readonly dueDate: string;
  readonly baseRent: number | null;
  readonly adjustments: number;
  readonly amountDue: number;
  readonly amountPaid: number;
  readonly balance: number;
  readonly status: BillStatus;
  readonly effectiveStatus: BillStatus;
  readonly daysOverdue: number;
  readonly notes: string | null;
  readonly createdAt: string;
}

export interface TenantPaymentRow {
  readonly id: string;
  readonly propertyName?: string;
  readonly amount: number;
  readonly paymentDate: string;
  readonly method: PaymentMethod;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly isReversal: boolean;
  readonly reversesPaymentId: string | null;
  readonly isReversed: boolean;
  readonly createdAt: string;
  readonly allocations: readonly PaymentAllocationDetail[];
}

export interface TenantRecentNotification {
  readonly id: string;
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface TenantOverviewData {
  readonly profile: {
    readonly fullName: string;
    readonly email: string;
    readonly phone: string | null;
    readonly accountStatus: AccountStatus;
  };
  readonly activeTenancy: TenantActiveTenancy | null;
  readonly summary: {
    readonly totalBilled: number;
    readonly totalPaid: number;
    readonly outstandingBalance: number;
    readonly overdueBills: number;
    readonly openBills: number;
    readonly unreadNotifications: number;
  };
  readonly nextDueBill: TenantBillRow | null;
  readonly recentNotifications: readonly TenantRecentNotification[];
}

export interface TenantProfileUpdateInput {
  readonly phone?: string;
  readonly address?: string;
  readonly emergencyContact?: string;
}
