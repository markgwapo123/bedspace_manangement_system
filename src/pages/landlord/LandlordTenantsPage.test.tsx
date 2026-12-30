import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { PropertySummaryRow, RoomSummaryRow } from '../../types/property';
import type { LandlordTenantRow } from '../../types/tenant';
import { LandlordTenantsPage } from './LandlordTenantsPage';

const SAMPLE_PROPERTIES: PropertySummaryRow[] = [
  {
    id: 'p-1',
    name: 'Sunrise Dorm',
    address: '123 Katipunan Ave',
    description: null,
    contactPhone: null,
    contactEmail: null,
    timezone: 'Asia/Manila',
    isActive: true,
    totalRooms: 1,
    occupiedRooms: 0,
    availableRooms: 1,
    fullRooms: 0,
    maintenanceRooms: 0,
    totalCapacity: 4,
    activeTenants: 0,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const SAMPLE_ROOMS: RoomSummaryRow[] = [
  {
    id: 'r-1',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    roomNumber: '101',
    roomType: 'Bedspace',
    capacity: 4,
    monthlyRate: 3500,
    description: null,
    isUnderMaintenance: false,
    isActive: true,
    activeTenantCount: 0,
    roomStatus: 'AVAILABLE',
    paidBills: 0,
    partialBills: 0,
    unpaidBills: 0,
    overdueBills: 0,
    activeTenants: [],
  },
];

const SAMPLE_TENANTS: LandlordTenantRow[] = [
  {
    id: 't-1',
    propertyId: 'p-1',
    propertyName: 'Sunrise Dorm',
    roomId: 'r-1',
    roomNumber: '101',
    roomType: 'Bedspace',
    fullName: 'Ben Cruz',
    email: 'ben@example.com',
    phone: '09171234567',
    address: null,
    emergencyContact: null,
    status: 'PENDING_INVITE',
    moveInDate: '2026-12-30',
    moveOutDate: null,
    rentDueDay: 5,
    monthlyRent: 3500,
    securityDeposit: 3500,
    outstandingBalance: 0,
    latestInvitationId: 'inv-1',
    latestInvitationStatus: 'PENDING',
    latestInvitationExpiresAt: '2027-01-02T00:00:00Z',
  },
];

describe('LandlordTenantsPage', () => {
  it('lists tenants, creates a new tenant, and shows the one-time activation link', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      rooms: SAMPLE_ROOMS,
      tenants: SAMPLE_TENANTS,
      error: null,
    });
    const onCreateTenant = vi.fn().mockResolvedValue({
      data: {
        tenantId: 't-2',
        invitationId: 'inv-2',
        activationToken: 'secret-token-xyz',
        expiresAt: '2027-01-02T00:00:00Z',
      },
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordTenantsPage
          loadData={loadData}
          onCreateTenant={onCreateTenant}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add tenant/i }));
    await user.type(screen.getByLabelText(/full name/i), 'Carla Reyes');
    await user.type(screen.getByLabelText(/email address/i), 'carla@example.com');
    await user.click(screen.getByRole('button', { name: /create & generate invite/i }));

    expect(onCreateTenant).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Carla Reyes',
        email: 'carla@example.com',
        propertyId: 'p-1',
        roomId: 'r-1',
      }),
    );

    expect(
      await screen.findByText(/one-time activation link/i),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue(/\/activate\?token=secret-token-xyz/)).toBeInTheDocument();
  });

  it('treats rooms filled by pending invites as unavailable and guards future move-in move-out dates', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      rooms: [
        {
          ...SAMPLE_ROOMS[0],
          capacity: 1,
          activeTenantCount: 0,
          pendingInviteCount: 1,
        },
      ],
      tenants: [
        {
          ...SAMPLE_TENANTS[0],
          moveInDate: '2099-05-01',
        },
      ],
      error: null,
    });

    render(
      <MemoryRouter>
        <LandlordTenantsPage loadData={loadData} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add tenant/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /move out/i }));
    const moveOutInput = screen.getByLabelText(/move-out date/i) as HTMLInputElement;
    expect(moveOutInput.min).toBe('2099-05-01');
    expect(moveOutInput.value).toBe('2099-05-01');
  });
});
