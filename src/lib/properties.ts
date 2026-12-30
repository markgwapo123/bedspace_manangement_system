import type {
  PropertyFormInput,
  PropertySummaryRow,
  RoomActiveTenantSummary,
  RoomFormInput,
  RoomStatus,
  RoomSummaryRow,
} from '../types/property';
import { toSafeErrorMessage } from './errors';
import { getSupabaseClient } from './supabase';

const VALID_ROOM_STATUSES = new Set<RoomStatus>([
  'AVAILABLE',
  'OCCUPIED',
  'FULL',
  'UNDER_MAINTENANCE',
]);

export function deriveRoomStatus(
  activeTenantCount: number,
  capacity: number,
  isUnderMaintenance: boolean,
): RoomStatus {
  if (isUnderMaintenance) return 'UNDER_MAINTENANCE';
  if (activeTenantCount >= capacity) return 'FULL';
  if (activeTenantCount > 0) return 'OCCUPIED';
  return 'AVAILABLE';
}

export function validatePropertyInput(input: PropertyFormInput): string | null {
  const name = input.name.trim();
  const address = input.address.trim();
  const description = input.description?.trim() ?? '';
  const phone = input.contactPhone?.trim() ?? '';
  const email = input.contactEmail?.trim() ?? '';
  const timezone = input.timezone.trim();

  if (!name) return 'Property name is required.';
  if (name.length > 150) return 'Property name must be 150 characters or fewer.';
  if (!address) return 'Property address is required.';
  if (address.length > 300) return 'Property address must be 300 characters or fewer.';
  if (description.length > 1000) return 'Description must be 1000 characters or fewer.';
  if (phone.length > 40) return 'Contact phone must be 40 characters or fewer.';
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return 'Enter a valid contact email address.';
  }
  if (!timezone) return 'Timezone is required.';
  return null;
}

export function validateRoomInput(input: RoomFormInput): string | null {
  const propertyId = input.propertyId.trim();
  const roomNumber = input.roomNumber.trim();
  const roomType = input.roomType.trim();
  const description = input.description?.trim() ?? '';

  if (!propertyId) return 'Select a property.';
  if (!roomNumber) return 'Room number is required.';
  if (roomNumber.length > 40) return 'Room number must be 40 characters or fewer.';
  if (!roomType) return 'Room type is required.';
  if (roomType.length > 60) return 'Room type must be 60 characters or fewer.';
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 500) {
    return 'Capacity must be a whole number between 1 and 500.';
  }
  if (!Number.isFinite(input.monthlyRate)) {
    return 'Enter a valid monthly rate.';
  }
  if (input.monthlyRate < 0) {
    return 'Monthly rate cannot be negative.';
  }
  if (input.monthlyRate > 9_999_999_999.99) {
    return 'Monthly rate exceeds maximum allowed value.';
  }
  if (Number(input.monthlyRate.toFixed(2)) !== input.monthlyRate) {
    return 'Monthly rate may have at most 2 decimal places.';
  }
  if (description.length > 1000) return 'Description must be 1000 characters or fewer.';
  return null;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function parsePropertySummaries(raw: unknown): PropertySummaryRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: PropertySummaryRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.name !== 'string' ||
      typeof r.address !== 'string'
    ) {
      continue;
    }

    rows.push({
      id: r.id,
      name: r.name,
      address: r.address,
      description: typeof r.description === 'string' ? r.description : null,
      contactPhone: typeof r.contact_phone === 'string' ? r.contact_phone : null,
      contactEmail: typeof r.contact_email === 'string' ? r.contact_email : null,
      timezone: typeof r.timezone === 'string' ? r.timezone : 'Asia/Manila',
      isActive: Boolean(r.is_active),
      totalRooms: toNumber(r.total_rooms),
      occupiedRooms: toNumber(r.occupied_rooms),
      availableRooms: toNumber(r.available_rooms),
      fullRooms: toNumber(r.full_rooms),
      maintenanceRooms: toNumber(r.maintenance_rooms),
      totalCapacity: toNumber(r.total_capacity),
      activeTenants: toNumber(r.active_tenants),
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
    });
  }

  return rows;
}

export function parseRoomSummaries(raw: unknown): RoomSummaryRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: RoomSummaryRow[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.property_id !== 'string' ||
      typeof r.room_number !== 'string'
    ) {
      continue;
    }

    const activeTenantCount = toNumber(r.active_tenant_count);
    const capacity = toNumber(r.capacity);
    const isUnderMaintenance = Boolean(r.is_under_maintenance);
    const roomStatus: RoomStatus = VALID_ROOM_STATUSES.has(
      r.room_status as RoomStatus,
    )
      ? (r.room_status as RoomStatus)
      : deriveRoomStatus(activeTenantCount, capacity, isUnderMaintenance);

    const activeTenants: RoomActiveTenantSummary[] = Array.isArray(
      r.active_tenants,
    )
      ? r.active_tenants
          .filter(
            (t): t is Record<string, unknown> =>
              Boolean(t && typeof t === 'object'),
          )
          .filter(
            (t) =>
              typeof t.id === 'string' &&
              typeof t.full_name === 'string' &&
              typeof t.email === 'string',
          )
          .map((t) => ({
            id: t.id as string,
            fullName: t.full_name as string,
            email: t.email as string,
            monthlyRent: toNumber(t.monthly_rent),
            moveInDate:
              typeof t.move_in_date === 'string' ? t.move_in_date : '',
          }))
      : [];

    rows.push({
      id: r.id,
      propertyId: r.property_id,
      propertyName: typeof r.property_name === 'string' ? r.property_name : '',
      roomNumber: r.room_number,
      roomType: typeof r.room_type === 'string' ? r.room_type : '',
      capacity,
      monthlyRate: toNumber(r.monthly_rate),
      description: typeof r.description === 'string' ? r.description : null,
      isUnderMaintenance,
      isActive: Boolean(r.is_active),
      activeTenantCount,
      pendingInviteCount: toNumber(r.pending_invite_count),
      roomStatus,
      paidBills: toNumber(r.paid_bills),
      partialBills: toNumber(r.partial_bills),
      unpaidBills: toNumber(r.unpaid_bills),
      overdueBills: toNumber(r.overdue_bills),
      activeTenants,
    });
  }

  return rows;
}

export async function fetchLandlordProperties(): Promise<{
  data: PropertySummaryRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_properties');
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parsePropertySummaries(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function saveLandlordProperty(
  input: PropertyFormInput,
): Promise<{ error: string | null }> {
  const validationError = validatePropertyInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_save_property', {
      p_id: input.id ?? null,
      p_name: input.name.trim(),
      p_address: input.address.trim(),
      p_description: input.description?.trim() || null,
      p_contact_phone: input.contactPhone?.trim() || null,
      p_contact_email: input.contactEmail?.trim() || null,
      p_timezone: input.timezone.trim(),
      p_is_active: input.isActive ?? true,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}

export async function fetchLandlordRooms(propertyId?: string | null): Promise<{
  data: RoomSummaryRow[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { data: [], error: 'Supabase is not configured.' };
  try {
    const { data, error } = await client.rpc('landlord_list_rooms', {
      p_property_id: propertyId ?? null,
    });
    if (error) return { data: [], error: toSafeErrorMessage(error) };
    return { data: parseRoomSummaries(data), error: null };
  } catch (error) {
    return { data: [], error: toSafeErrorMessage(error) };
  }
}

export async function saveLandlordRoom(
  input: RoomFormInput,
): Promise<{ error: string | null }> {
  const validationError = validateRoomInput(input);
  if (validationError) return { error: validationError };

  const client = getSupabaseClient();
  if (!client) return { error: 'Supabase is not configured.' };

  try {
    const { error } = await client.rpc('landlord_save_room', {
      p_id: input.id ?? null,
      p_property_id: input.propertyId.trim(),
      p_room_number: input.roomNumber.trim(),
      p_room_type: input.roomType.trim(),
      p_capacity: input.capacity,
      p_monthly_rate: input.monthlyRate,
      p_description: input.description?.trim() || null,
      p_is_under_maintenance: input.isUnderMaintenance ?? false,
      p_is_active: input.isActive ?? true,
    });
    return { error: error ? toSafeErrorMessage(error) : null };
  } catch (error) {
    return { error: toSafeErrorMessage(error) };
  }
}
