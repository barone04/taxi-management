import type { LoginResponse, Profile } from '../types';
import { get, send } from './client';

export const authApi = {
  login: (username: string, password: string) => send<LoginResponse>('post', '/auth/login', { username, password }),
  logout: () => send<{ loggedOut: boolean }>('post', '/auth/logout', {}),
  me: () => get<Profile>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    send<{ changed: boolean }>('post', '/auth/change-password', { currentPassword, newPassword }),
};
