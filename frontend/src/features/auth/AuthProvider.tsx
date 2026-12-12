import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi } from '../../api/auth';
import { refreshSession, setAccessToken, setSessionExpiredHandler } from '../../api/client';
import type { Profile, Role } from '../../types';

interface AuthState {
  user: Profile | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  const reload = useCallback(async () => {
    setUser(await authApi.me());
  }, []);

  // Restore the session from the httpOnly refresh cookie on page load
  useEffect(() => {
    (async () => {
      try {
        if (await refreshSession()) await reload();
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [reload]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setUser(null);
      qc.clear();
    });
  }, [qc]);

  const login = useCallback(
    async (username: string, password: string) => {
      const r = await authApi.login(username, password);
      setAccessToken(r.accessToken);
      await reload();
    },
    [reload],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
      qc.clear();
    }
  }, [qc]);

  const value = useMemo<AuthState>(
    () => ({ user, loading, login, logout, reload, hasRole: (...roles) => !!user && roles.includes(user.role) }),
    [user, loading, login, logout, reload],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
