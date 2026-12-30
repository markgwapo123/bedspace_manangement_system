import { describe, expect, it } from 'vitest';
import {
  deriveRoomStatus,
  parsePropertySummaries,
  parseRoomSummaries,
  validatePropertyInput,
  validateRoomInput,
} from './properties';

describe('deriveRoomStatus', () => {
  it('derives UNDER_MAINTENANCE, FULL, OCCUPIED, and AVAILABLE accurately', () => {
    expect(deriveRoomStatus(0, 4, true)).toBe('UNDER_MAINTENANCE');
    expect(deriveRoomStatus(2, 4, true)).toBe('UNDER_MAINTENANCE');
    expect(deriveRoomStatus(4, 4, false)).toBe('FULL');
    expect(deriveRoomStatus(2, 4, false)).toBe('OCCUPIED');
    expect(deriveRoomStatus(0, 4, false)).toBe('AVAILABLE');
  });
});

describe('validatePropertyInput', () => {
  it('rejects blank name/address, invalid email, or blank timezone', () => {
    expect(
      validatePropertyInput({
        name: '',
        address: '123 Main St',
        timezone: 'Asia/Manila',
      }),
    ).toBe('Property name is required.');

    expect(
      validatePropertyInput({
        name: 'Sunrise Dorm',
        address: '   ',
        timezone: 'Asia/Manila',
      }),
    ).toBe('Property address is required.');

    expect(
      validatePropertyInput({
        name: 'Sunrise Dorm',
        address: '123 Main St',
        contactEmail: 'bad-email',
        timezone: 'Asia/Manila',
      }),
    ).toBe('Enter a valid contact email address.');
  });

  it('accepts valid property input', () => {
    expect(
      validatePropertyInput({
        name: 'Sunrise Dorm',
        address: '123 Katipunan Ave',
        contactEmail: 'desk@sunrise.ph',
        contactPhone: '+63 917 555 0100',
        timezone: 'Asia/Manila',
      }),
    ).toBeNull();
  });
});

describe('validateRoomInput', () => {
  it('rejects missing property, blank room number/type, invalid capacity, or invalid monthly rate', () => {
    expect(
      validateRoomInput({
        propertyId: '',
        roomNumber: '101',
        roomType: 'Bedspace',
        capacity: 4,
        monthlyRate: 3500,
      }),
    ).toBe('Select a property.');

    expect(
      validateRoomInput({
        propertyId: 'p-1',
        roomNumber: '101',
        roomType: 'Bedspace',
        capacity: 0,
        monthlyRate: 3500,
      }),
    ).toBe('Capacity must be a whole number between 1 and 500.');

    expect(
      validateRoomInput({
        propertyId: 'p-1',
        roomNumber: '101',
        roomType: 'Bedspace',
        capacity: 4,
        monthlyRate: 3500.555,
      }),
    ).toBe('Monthly rate may have at most 2 decimal places.');
  });

  it('accepts valid room input including tricky IEEE-754 two-decimal rates like 19.99 and 2500.55', () => {
    expect(
      validateRoomInput({
        propertyId: 'p-1',
        roomNumber: '201-A',
        roomType: '4-Bed Shared',
        capacity: 4,
        monthlyRate: 3500,
      }),
    ).toBeNull();

    expect(
      validateRoomInput({
        propertyId: 'p-1',
        roomNumber: '201-B',
        roomType: '4-Bed Shared',
        capacity: 4,
        monthlyRate: 19.99,
      }),
    ).toBeNull();

    expect(
      validateRoomInput({
        propertyId: 'p-1',
        roomNumber: '201-C',
        roomType: '4-Bed Shared',
        capacity: 4,
        monthlyRate: 2500.55,
      }),
    ).toBeNull();
  });
});

describe('parsePropertySummaries & parseRoomSummaries', () => {
  it('parses property and room RPC arrays cleanly', () => {
    const props = parsePropertySummaries([
      {
        id: 'p-1',
        name: 'Sunrise Dorm',
        address: '123 Main St',
        description: 'Near campus',
        contact_phone: '0917',
        contact_email: 'desk@sunrise.ph',
        timezone: 'Asia/Manila',
        is_active: true,
        total_rooms: 6,
        occupied_rooms: 4,
        available_rooms: 1,
        full_rooms: 2,
        maintenance_rooms: 1,
        total_capacity: 20,
        active_tenants: 11,
        created_at: '2026-12-30T00:00:00Z',
      },
    ]);
    expect(props).toHaveLength(1);
    expect(props[0]).toMatchObject({
      id: 'p-1',
      name: 'Sunrise Dorm',
      totalRooms: 6,
      activeTenants: 11,
    });

    const rooms = parseRoomSummaries([
      {
        id: 'r-1',
        property_id: 'p-1',
        property_name: 'Sunrise Dorm',
        room_number: '101',
        room_type: 'Bedspace',
        capacity: 4,
        monthly_rate: 3500,
        description: 'Lower & upper bunks',
        is_under_maintenance: false,
        is_active: true,
        active_tenant_count: 2,
        room_status: 'OCCUPIED',
        paid_bills: 1,
        partial_bills: 1,
        unpaid_bills: 0,
        overdue_bills: 0,
        active_tenants: [
          {
            id: 't-1',
            full_name: 'Ben Cruz',
            email: 'ben@example.com',
            monthly_rent: 3500,
            move_in_date: '2026-11-01',
          },
        ],
      },
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      roomNumber: '101',
      roomStatus: 'OCCUPIED',
      activeTenantCount: 2,
    });
    expect(rooms[0].activeTenants).toHaveLength(1);
  });
});
