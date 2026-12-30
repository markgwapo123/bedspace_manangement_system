export interface LandlordExpenseRow {
  readonly id: string;
  readonly propertyId: string | null;
  readonly propertyName: string | null;
  readonly category: string;
  readonly description: string;
  readonly amount: number;
  readonly expenseDate: string;
  readonly receiptPath: string | null;
  readonly isVoid: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ExpenseFormInput {
  readonly id?: string | null;
  readonly propertyId?: string | null;
  readonly category: string;
  readonly description: string;
  readonly amount: number;
  readonly expenseDate: string;
  readonly receiptPath?: string | null;
}

export interface OperationalFinancialSummary {
  readonly rentBilled: number;
  readonly rentCollected: number;
  readonly totalExpenses: number;
  readonly generalExpenses?: number;
  readonly netIncome: number;
  readonly collectionRatePct: number;
  readonly outstandingBalance: number;
  readonly overdueBalance: number;
}

export interface OperationalOccupancySummary {
  readonly totalRooms: number;
  readonly occupiedRooms: number;
  readonly availableRooms: number;
  readonly fullRooms: number;
  readonly maintenanceRooms: number;
  readonly totalCapacity: number;
  readonly activeTenants: number;
  readonly occupancyRatePct: number;
}

export interface MonthlyCashflowRow {
  readonly month: string;
  readonly rentBilled: number;
  readonly rentCollected: number;
  readonly expenses: number;
  readonly netIncome: number;
}

export interface ExpenseCategorySummaryRow {
  readonly category: string;
  readonly count: number;
  readonly totalAmount: number;
}

export interface PropertyPerformanceRow {
  readonly propertyId: string;
  readonly propertyName: string;
  readonly activeTenants: number;
  readonly totalCapacity: number;
  readonly rentBilled: number;
  readonly rentCollected: number;
  readonly outstandingBalance: number;
  readonly expenses: number;
  readonly netIncome: number;
}

export interface OutstandingTenantRow {
  readonly tenantId: string;
  readonly fullName: string;
  readonly propertyName: string;
  readonly roomNumber: string | null;
  readonly openBills: number;
  readonly overdueBills: number;
  readonly outstandingBalance: number;
}

export interface OperationalReportData {
  readonly financialSummary: OperationalFinancialSummary;
  readonly occupancySummary: OperationalOccupancySummary;
  readonly monthlyTrend: readonly MonthlyCashflowRow[];
  readonly expensesByCategory: readonly ExpenseCategorySummaryRow[];
  readonly propertyBreakdown: readonly PropertyPerformanceRow[];
  readonly outstandingTenants: readonly OutstandingTenantRow[];
}
