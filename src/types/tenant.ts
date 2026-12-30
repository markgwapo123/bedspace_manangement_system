import type { InvitationStatus, TenantStatus } from './database';

export interface LandlordTenantRow {
  readonly id: string;
  readonly propertyId: string;
  readonly propertyName: string;
  readonly roomId: string | null;
  readonly roomNumber: string | null;
  readonly roomType: string | null;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly address: string | null;
  readonly emergencyContact: string | null;
  readonly status: TenantStatus;
  readonly moveInDate: string;
  readonly moveOutDate: string | null;
  readonly rentDueDay: number | null;
  readonly monthlyRent: number;
  readonly securityDeposit: number;
  readonly outstandingBalance: number;
  readonly latestInvitationId: string | null;
  readonly latestInvitationStatus: InvitationStatus | null;
  readonly latestInvitationExpiresAt: string | null;
}

export interface TenantCreateInput {
  readonly propertyId: string;
  readonly roomId: string;
  readonly fullName: string;
  readonly email: string;
  readonly moveInDate: string;
  readonly monthlyRent: number;
  readonly securityDeposit: number;
  readonly rentDueDay?: number | null;
  readonly phone?: string;
  readonly address?: string;
  readonly emergencyContact?: string;
}

export interface TenantUpdateInput {
  readonly tenantId: string;
  readonly propertyId: string;
  readonly roomId: string;
  readonly fullName: string;
  readonly moveInDate: string;
  readonly monthlyRent: number;
  readonly securityDeposit: number;
  readonly rentDueDay?: number | null;
  readonly phone?: string;
  readonly address?: string;
  readonly emergencyContact?: string;
}

export interface IssuedInvitationResult {
  readonly tenantId: string;
  readonly invitationId: string;
  readonly activationToken: string;
  readonly expiresAt: string;
}

export type InvitationPreviewResult =
  | { readonly valid: false }
  | {
      readonly valid: true;
      readonly tenantName: string;
      readonly email: string;
      readonly propertyName: string;
      readonly roomNumber: string;
      readonly expiresAt: string;
    };
