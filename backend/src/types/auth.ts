export const ROLES = ['ADMIN', 'DISPATCHER', 'DRIVER'] as const;
export type RoleName = (typeof ROLES)[number];

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: RoleName;
  /** Set when the user is linked to a driver profile. */
  driverId: string | null;
}

export interface DeviceAuth {
  deviceId: string;
  deviceCode: string;
  vehicleId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      device?: DeviceAuth;
      requestId?: string;
    }
  }
}
