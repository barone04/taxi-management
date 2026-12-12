import type { AuditLog, Role, Setting, UserAccount } from '../types';
import { get, getPage, send } from './client';

export interface UserInput {
  username?: string;
  email?: string;
  fullName?: string;
  password?: string;
  role?: Role;
  isActive?: boolean;
  driverId?: string | null;
}

export const usersApi = {
  list: (q: { page?: number; pageSize?: number; search?: string; role?: Role; isActive?: boolean; sortBy?: string; sortOrder?: string }) =>
    getPage<UserAccount>('/users', q),
  create: (body: UserInput) => send<UserAccount>('post', '/users', body),
  update: (id: string, body: UserInput) => send<UserAccount>('patch', `/users/${id}`, body),
  deactivate: (id: string) => send<{ id: string }>('delete', `/users/${id}`),
};

export const settingsApi = {
  list: () => get<Setting[]>('/settings'),
  update: (values: Record<string, number>) => send<Setting[]>('patch', '/settings', values),
};

export const auditApi = {
  list: (q: { page?: number; pageSize?: number; search?: string; entityType?: string; action?: string; from?: string; to?: string }) =>
    getPage<AuditLog>('/audit-logs', q),
};
