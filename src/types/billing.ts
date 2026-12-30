import type { BillStatus, PaymentMethod, TenantStatus } from './database';

export interface LandlordBillRow {
  readonly id: string;
  readonly tenantId: string;
  readonly tenantName: string;
  readonly tenantEmail: string;
  readonly tenantStatus: TenantStatus;
  readonly propertyId: string;
  readonly propertyName: string;
  readonly roomId: string;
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

export interface BillCreateInput {
  readonly tenantId: string;
  readonly billingPeriodStart: string;
  readonly billingPeriodEnd: string;
  readonly dueDate: string;
  readonly baseRent: number;
  readonly adjustments: number;
  readonly notes?: string;
}

export interface PaymentAllocationInput {
  readonly billId: string;
  readonly amount: number;
}

export interface PaymentAllocationDetail {
  readonly id: string;
  readonly billId: string;
  readonly billingPeriodStart: string;
  readonly billingPeriodEnd: string;
  readonly dueDate: string;
  readonly amountAllocated: number;
}

export interface LandlordPaymentRow {
  readonly id: string;
  readonly tenantId: string;
  readonly tenantName: string;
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

export interface RecordPaymentInput {
  readonly tenantId: string;
  readonly amount: number;
  readonly paymentDate: string;
  readonly method: PaymentMethod;
  readonly referenceNumber?: string;
  readonly notes?: string;
  readonly allocations?: readonly PaymentAllocationInput[] | null;
}
