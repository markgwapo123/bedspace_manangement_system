import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { PropertySummaryRow, RoomSummaryRow } from '../../types/property';
import { LandlordRoomsPage } from './LandlordRoomsPage';

const SAMPLE_PROPERTIES: PropertySummaryRow[] = [
  {
    id: 'p-1',
    name: 'Sunrise Residences',
    address: '123 Katipunan Ave',
    description: null,
    contactPhone: null,
    contactEmail: null,
    timezone: 'Asia/Manila',
    isActive: true,
    totalRooms: 2,
    occupiedRooms: 1,
    availableRooms: 1,
    fullRooms: 0,
    maintenanceRooms: 0,
    totalCapacity: 6,
    activeTenants: 2,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

const SAMPLE_ROOMS: RoomSummaryRow[] = [
  {
    id: 'r-1',
    propertyId: 'p-1',
    propertyName: 'Sunrise Residences',
    roomNumber: '101',
    roomType: '4-Bed Shared',
    capacity: 4,
    monthlyRate: 3500,
    description: 'Air-conditioned room',
    isUnderMaintenance: false,
    isActive: true,
    activeTenantCount: 2,
    roomStatus: 'OCCUPIED',
    paidBills: 1,
    partialBills: 0,
    unpaidBills: 1,
    overdueBills: 0,
    activeTenants: [
      {
        id: 't-1',
        fullName: 'Ben Cruz',
        email: 'ben@example.com',
        monthlyRent: 3500,
        moveInDate: '2026-11-01',
      },
    ],
  },
  {
    id: 'r-2',
    propertyId: 'p-1',
    propertyName: 'Sunrise Residences',
    roomNumber: '102',
    roomType: 'Single',
    capacity: 1,
    monthlyRate: 6500,
    description: null,
    isUnderMaintenance: true,
    isActive: true,
    activeTenantCount: 0,
    roomStatus: 'UNDER_MAINTENANCE',
    paidBills: 0,
    partialBills: 0,
    unpaidBills: 0,
    overdueBills: 0,
    activeTenants: [],
  },
];

describe('LandlordRoomsPage', () => {
  it('filters by derived room status, opens room details, and submits a new room', async () => {
    const user = userEvent.setup();
    const loadData = vi.fn().mockResolvedValue({
      properties: SAMPLE_PROPERTIES,
      rooms: SAMPLE_ROOMS,
      error: null,
    });
    const onSaveRoom = vi.fn().mockResolvedValue({ error: null });

    render(
      <MemoryRouter>
        <LandlordRoomsPage loadData={loadData} onSaveRoom={onSaveRoom} />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Room 101')).toBeInTheDocument();
    expect(screen.getByText('Room 102')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Maintenance' }));
    expect(screen.getByText('Room 102')).toBeInTheDocument();
    expect(screen.queryByText('Room 101')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All' }));
    await user.click(screen.getAllByRole('button', { name: /view details/i })[0]);
    expect(screen.getByText('Ben Cruz')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: /add room/i }));
    await user.type(screen.getByLabelText(/room number/i), '201');
    await user.type(screen.getByLabelText(/room type/i), 'Double');
    await user.clear(screen.getByLabelText(/capacity/i));
    await user.type(screen.getByLabelText(/capacity/i), '2');
    await user.clear(screen.getByLabelText(/monthly rate/i));
    await user.type(screen.getByLabelText(/monthly rate/i), '4500');
    await user.click(screen.getByRole('button', { name: /create room/i }));

    expect(onSaveRoom).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 'p-1',
        roomNumber: '201',
        roomType: 'Double',
        capacity: 2,
        monthlyRate: 4500,
      }),
    );
  });

  it('badges inactive rooms as Inactive and excludes them from the Available filter', async () => {
    const user = userEvent.setup();
    const inactiveRoom: RoomSummaryRow = {
      ...SAMPLE_ROOMS[1],
      id: 'r-inactive',
      roomNumber: '999',
      isUnderMaintenance: false,
      isActive: false,
      roomStatus: 'AVAILABLE',
    };

    render(
      <MemoryRouter>
        <LandlordRoomsPage
          loadData={vi.fn().mockResolvedValue({
            properties: SAMPLE_PROPERTIES,
            rooms: [inactiveRoom],
            error: null,
          })}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Room 999')).toBeInTheDocument();
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Available' }));
    expect(screen.queryByText('Room 999')).not.toBeInTheDocument();
  });
});
