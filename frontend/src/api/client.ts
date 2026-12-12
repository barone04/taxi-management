import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import type { ApiEnvelope, LoginResponse, Paged, PageMeta } from '../types';

/**
 * HTTP client.
 *  - access token kept in memory only (never in localStorage)
 *  - refresh token lives in an httpOnly cookie set by the backend
 *  - 401 => one shared refresh attempt, then retry the original request
 */
let accessToken: string | null = null;
const listeners = new Set<(token: string | null) => void>();

export const getAccessToken = () => accessToken;
export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((l) => l(token));
}
export function onTokenChange(fn: (token: string | null) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let onSessionExpired: (() => void) | null = null;
export const setSessionExpiredHandler = (fn: () => void) => {
  onSessionExpired = fn;
};

export const http = axios.create({ baseURL: '/api', withCredentials: true, timeout: 60_000 });

http.interceptors.request.use((config) => {
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  return config;
});

let refreshing: Promise<string | null> | null = null;

export function refreshSession(): Promise<string | null> {
  refreshing ??= axios
    .post<ApiEnvelope<LoginResponse>>('/api/auth/refresh', {}, { withCredentials: true })
    .then((r) => {
      setAccessToken(r.data.data.accessToken);
      return r.data.data.accessToken;
    })
    .catch(() => {
      setAccessToken(null);
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

http.interceptors.response.use(
  (r) => r,
  async (error: AxiosError<{ error?: { code?: string } }>) => {
    const original = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;
    const url = original?.url ?? '';
    if (error.response?.status === 401 && original && !original._retried && !url.startsWith('/auth/')) {
      original._retried = true;
      const token = await refreshSession();
      if (token) return http(original);
      onSessionExpired?.();
    }
    return Promise.reject(error);
  },
);

export interface ApiErrorBody {
  success: false;
  error: { code: string; message: string; details?: Array<{ path?: string; message?: string; reason?: string }> | unknown };
}

export function getErrorMessage(err: unknown, fallback = 'Đã xảy ra lỗi, vui lòng thử lại'): string {
  if (axios.isAxiosError(err)) {
    const body = err.response?.data as ApiErrorBody | undefined;
    if (body?.error) {
      const details = Array.isArray(body.error.details) ? body.error.details : [];
      const first = details[0] as { path?: string; message?: string } | undefined;
      return first?.message && body.error.code === 'VALIDATION_ERROR'
        ? `${body.error.message}: ${first.path ? first.path + ' – ' : ''}${first.message}`
        : body.error.message;
    }
    if (err.code === 'ECONNABORTED') return 'Hết thời gian chờ phản hồi từ máy chủ';
    if (!err.response) return 'Không kết nối được máy chủ';
  }
  return fallback;
}

/** GET returning `data` only. */
export async function get<T>(url: string, params?: object): Promise<T> {
  const r = await http.get<ApiEnvelope<T>>(url, { params: clean(params) });
  return r.data.data;
}

/** GET for paginated lists. */
export async function getPage<T>(url: string, params?: object): Promise<Paged<T>> {
  const r = await http.get<ApiEnvelope<T[], PageMeta>>(url, { params: clean(params) });
  return { items: r.data.data, meta: r.data.meta! };
}

export async function getWithMeta<T, M>(url: string, params?: object): Promise<{ data: T; meta: M }> {
  const r = await http.get<ApiEnvelope<T, M>>(url, { params: clean(params) });
  return { data: r.data.data, meta: r.data.meta as M };
}

export async function send<T>(method: 'post' | 'patch' | 'delete', url: string, body?: unknown): Promise<T> {
  const r = await http.request<ApiEnvelope<T>>({ method, url, data: body });
  return r.data.data;
}

/** Download a file (e.g. CSV) with the auth header attached. */
export async function download(url: string, params: object, fallbackName: string) {
  const r = await http.get(url, { params: clean(params), responseType: 'blob' });
  const cd = (r.headers['content-disposition'] as string | undefined) ?? '';
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const href = URL.createObjectURL(r.data as Blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  URL.revokeObjectURL(href);
}

function clean(params?: object) {
  if (!params) return undefined;
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)),
  );
}
