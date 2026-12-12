import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { TEST_PASSWORD } from './db';

let app: Express | null = null;

export function getApp(): Express {
  if (!app) app = createApp();
  return app;
}

export function api() {
  return request(getApp());
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: { id: string; role: string; driverId: string | null };
}

export async function login(username: string, password = TEST_PASSWORD): Promise<LoginResult> {
  const res = await api().post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`login(${username}) failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as LoginResult;
}

export async function tokenFor(username: string) {
  return (await login(username)).accessToken;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
