import type { NotificationStatus, NotificationType } from './database';

export interface LandlordNotificationRow {
  readonly id: string;
  readonly tenantId: string;
  readonly tenantName: string;
  readonly propertyName: string;
  readonly roomNumber: string | null;
  readonly billId: string | null;
  readonly billDueDate: string | null;
  readonly billBalance: number | null;
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
  readonly status: NotificationStatus;
  readonly sentAt: string;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface TenantNotificationRow {
  readonly id: string;
  readonly propertyName: string;
  readonly billId: string | null;
  readonly billDueDate: string | null;
  readonly billBalance: number | null;
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
  readonly sentAt: string;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface ManualAlertInput {
  readonly tenantId: string;
  readonly title: string;
  readonly message: string;
  readonly billId?: string | null;
}

export interface ReminderRunSummary {
  readonly upcoming5dSent: number;
  readonly dueTodaySent: number;
  readonly overdueDailySent: number;
  readonly billsMarkedOverdue: number;
}
