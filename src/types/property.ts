export type RoomStatus =
  | 'AVAILABLE'
  | 'OCCUPIED'
  | 'FULL'
  | 'UNDER_MAINTENANCE';

export interface PropertySummaryRow {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly description: string | null;
  readonly contactPhone: string | null;
  readonly contactEmail: string | null;
  readonly timezone: string;
  readonly isActive: boolean;
  readonly totalRooms: number;
  readonly occupiedRooms: number;
  readonly availableRooms: number;
  readonly fullRooms: number;
  readonly maintenanceRooms: number;
  readonly totalCapacity: number;
  readonly activeTenants: number;
  readonly createdAt: string;
}

export interface PropertyFormInput {
  readonly id?: string | null;
  readonly name: string;
  readonly address: string;
  readonly description?: string;
  readonly contactPhone?: string;
  readonly contactEmail?: string;
  readonly timezone: string;
  readonly isActive?: boolean;
}

export interface RoomActiveTenantSummary {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly monthlyRent: number;
  readonly moveInDate: string;
}

export interface RoomSummaryRow {
  readonly id: string;
  readonly propertyId: string;
  readonly propertyName: string;
  readonly roomNumber: string;
  readonly roomType: string;
  readonly capacity: number;
  readonly monthlyRate: number;
  readonly description: string | null;
  readonly isUnderMaintenance: boolean;
  readonly isActive: boolean;
  readonly activeTenantCount: number;
  readonly pendingInviteCount?: number;
  readonly roomStatus: RoomStatus;
  readonly paidBills: number;
  readonly partialBills: number;
  readonly unpaidBills: number;
  readonly overdueBills: number;
  readonly activeTenants: readonly RoomActiveTenantSummary[];
}

export interface RoomFormInput {
  readonly id?: string | null;
  readonly propertyId: string;
  readonly roomNumber: string;
  readonly roomType: string;
  readonly capacity: number;
  readonly monthlyRate: number;
  readonly description?: string;
  readonly isUnderMaintenance?: boolean;
  readonly isActive?: boolean;
}
