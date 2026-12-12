export type Role = 'ADMIN' | 'DISPATCHER' | 'DRIVER';
export type VehicleStatus = 'AVAILABLE' | 'ON_TRIP' | 'MAINTENANCE' | 'OFFLINE';
export type DriverStatus = 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE';
export type TripStatus = 'PENDING' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type DeviceStatus = 'ACTIVE' | 'INACTIVE';
export type SignalStatus = 'ONLINE' | 'LOST' | 'NO_DATA';

export interface ApiEnvelope<T, M = unknown> {
  success: boolean;
  data: T;
  meta?: M;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  driverId: string | null;
}

export interface Profile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: string | null;
  driver: {
    id: string;
    driverCode: string;
    fullName: string;
    status: DriverStatus;
    currentVehicle: { id: string; vehicleCode: string; licensePlate: string; status: VehicleStatus } | null;
  } | null;
}

export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: AuthUser;
}

export interface DriverRef {
  id: string;
  driverCode: string;
  fullName: string;
  phone?: string;
  status?: DriverStatus;
}

export interface VehicleRef {
  id: string;
  vehicleCode: string;
  licensePlate: string;
  status?: VehicleStatus;
}

export interface Vehicle {
  id: string;
  vehicleCode: string;
  licensePlate: string;
  brand: string;
  model: string;
  seatCapacity: number;
  manufactureYear: number;
  color: string | null;
  status: VehicleStatus;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  currentDriver: DriverRef | null;
  assignedAt: string | null;
  gpsDevice: { id: string; deviceCode: string; imei: string; status: DeviceStatus; lastSeenAt: string | null } | null;
  lastPosition: { recordedAt: string; receivedAt: string; speedKmh: number | null; heading: number | null } | null;
  activeTrip?: { id: string; tripCode: string; status: TripStatus } | null;
  stats?: { completedTrips: number; totalDistanceMeters: number };
}

export interface Driver {
  id: string;
  userId: string | null;
  driverCode: string;
  fullName: string;
  phone: string;
  email: string | null;
  licenseNumber: string;
  licenseExpiryDate: string;
  licenseExpired: boolean;
  status: DriverStatus;
  createdAt: string;
  updatedAt: string;
  user: { id: string; username: string; isActive: boolean } | null;
  currentVehicle: VehicleRef | null;
  totalCompletedTrips: number;
  stats?: {
    tripsByStatus: Partial<Record<TripStatus, number>>;
    totalTrips: number;
    totalDistanceMeters: number;
    totalRevenue: number;
  };
}

export interface Assignment {
  id: string;
  vehicleId: string;
  driverId: string;
  assignedAt: string;
  unassignedAt: string | null;
  note: string | null;
  vehicle?: VehicleRef;
  driver?: DriverRef;
  assignedByUser: { id: string; username: string; fullName: string } | null;
}

export interface Trip {
  id: string;
  tripCode: string;
  status: TripStatus;
  vehicle: VehicleRef | null;
  driver: (DriverRef & { phone: string | null }) | null;
  customerName: string | null;
  customerPhone: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLocation: LatLng | null;
  dropoffLocation: LatLng | null;
  requestedAt: string;
  assignedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
  fareAmount: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TripStatusHistory {
  id: string;
  previousStatus: TripStatus | null;
  newStatus: TripStatus;
  changedAt: string;
  reason: string | null;
  changedByUser: { id: string; username: string; fullName: string } | null;
}

export interface JourneyPoint {
  id: string;
  lat: number;
  lng: number;
  t: string;
  speedKmh: number;
  heading: number | null;
  accuracy: number | null;
  altitude: number | null;
  distanceFromStart: number;
}

export interface JourneyStop {
  startTime: string;
  endTime: string;
  durationSeconds: number;
  lat: number;
  lng: number;
}

export interface JourneyGap {
  startTime: string;
  endTime: string;
  durationSeconds: number;
  distanceMeters: number;
  from: LatLng;
  to: LatLng;
}

export interface JourneySummary {
  totalPoints: number;
  validPoints: number;
  duplicatePoints: number;
  invalidPoints: number;
  lowAccuracyPoints: number;
  outlierPoints: number;
  startTime: string | null;
  endTime: string | null;
  distanceMeters: number;
  estimatedDistanceMeters: number;
  totalDistanceMeters: number;
  durationSeconds: number;
  movingSeconds: number;
  stoppedSeconds: number;
  signalLostSeconds: number;
  avgSpeedKmh: number;
  avgMovingSpeedKmh: number;
  maxSpeedKmh: number;
  stopCount: number;
  gapCount: number;
}

export interface GeoFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'Point'; coordinates: number[] };
  properties: { kind: 'actual' | 'estimated' | 'start' | 'end' | 'stop'; [k: string]: unknown };
}

export interface Journey {
  summary: JourneySummary;
  points: JourneyPoint[];
  anomalies: Array<{ id: string; lat: number; lng: number; t: string; flag: string }>;
  stops: JourneyStop[];
  gaps: JourneyGap[];
  geojson: { type: 'FeatureCollection'; features: GeoFeature[] };
  display: { simplifyToleranceMeters: number; returnedPoints: number; downsampled: boolean };
}

export interface TrackingVehicle {
  vehicleId: string;
  vehicleCode: string;
  licensePlate: string;
  brand: string;
  model: string;
  status: VehicleStatus;
  position: {
    gpsPositionId: string | null;
    lat: number;
    lng: number;
    speedKmh: number | null;
    heading: number | null;
    accuracy: number | null;
    recordedAt: string;
    receivedAt: string;
  } | null;
  signal: { status: SignalStatus; lastRecordedAt: string | null; ageSeconds: number | null; thresholdSeconds: number };
  driver: DriverRef | null;
  trip: { id: string; tripCode: string; status: TripStatus; startedAt: string | null; pickupAddress: string; dropoffAddress: string } | null;
  device: { deviceCode: string; lastSeenAt: string | null } | null;
  trail?: Array<{ lat: number; lng: number; speedKmh: number | null; heading: number | null; recordedAt: string }>;
}

export interface TrackingMeta {
  signalLostSeconds: number;
  serverTime: string;
  summary: { total: number; online: number; lost: number; noData: number; byStatus: Record<string, number> };
}

export interface GpsDevice {
  id: string;
  deviceCode: string;
  imei: string;
  apiKeyPrefix: string | null;
  status: DeviceStatus;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle: VehicleRef | null;
  apiKey?: string;
}

export interface UserAccount {
  id: string;
  username: string;
  email: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  role: { id: number; name: Role };
  driver: { id: string; driverCode: string; fullName: string } | null;
}

export interface Setting {
  key: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  description: string | null;
  updatedAt: string | null;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  ipAddress: string | null;
  createdAt: string;
  user: { id: string; username: string; fullName: string } | null;
}

export interface Overview {
  totalVehicles: number;
  activeVehicles: number;
  onTripVehicles: number;
  maintenanceVehicles: number;
  disconnectedVehicles: number;
  totalDrivers: number;
  activeDrivers: number;
  activeTrips: number;
  totalTrips: number;
  completedTrips: number;
  cancelledTrips: number;
  inProgressTrips: number;
  waitingTrips: number;
  totalDistanceMeters: number;
  totalRevenue: number;
  totalDurationSeconds: number;
}
