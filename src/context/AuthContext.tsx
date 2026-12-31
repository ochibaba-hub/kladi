import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PublicUser, SellerStatus } from '../shared/types';
import { apiFetch, setApiToken } from '../lib/api';
import { signOutFirebase } from '../lib/firebase';

interface AuthContextValue {
  user: PublicUser | null;
  sellerStatus: SellerStatus | null;
  unreadNotifications: number;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<{ requiresMfa?: boolean; mfaTicket?: string }>;
  verifyMfaLogin: (mfaTicket: string, code: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    displayName: string;
    phoneKe?: string;
    acceptedTerms?: boolean;
    ageConfirmed?: boolean;
    marketingOptIn?: boolean;
  }) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [sellerStatus, setSellerStatus] = useState<SellerStatus | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async (preserveOnTransientError = false) => {
    try {
      const data = await apiFetch<{
        user: PublicUser;
        sellerStatus: SellerStatus | null;
        unreadNotifications: number;
      }>('/api/auth/me');
      setUser(data.user);
      setSellerStatus(data.sellerStatus);
      setUnreadNotifications(data.unreadNotifications || 0);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (!preserveOnTransientError || status === 401) {
        setUser(null);
        setSellerStatus(null);
        setUnreadNotifications(0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth(false);
  }, [refreshAuth]);

  const applySession = useCallback(
    async (data: { user: PublicUser; token: string }) => {
      setApiToken(data.token);
      setUser(data.user);
      await refreshAuth(true);
    },
    [refreshAuth]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiFetch<{
        requiresMfa?: boolean;
        mfaTicket?: string;
        user?: PublicUser;
        token?: string;
      }>('/api/auth/login', {
        method: 'POST',
        json: { email, password },
      });
      if (data.requiresMfa && data.mfaTicket) {
        return { requiresMfa: true, mfaTicket: data.mfaTicket };
      }
      if (data.user && data.token) {
        await applySession({ user: data.user, token: data.token });
      }
      return { requiresMfa: false };
    },
    [applySession]
  );

  const verifyMfaLogin = useCallback(
    async (mfaTicket: string, code: string) => {
      const data = await apiFetch<{ user: PublicUser; token: string }>('/api/auth/mfa/verify-login', {
        method: 'POST',
        json: { mfaTicket, code },
      });
      await applySession(data);
    },
    [applySession]
  );

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      displayName: string;
      phoneKe?: string;
      acceptedTerms?: boolean;
      ageConfirmed?: boolean;
      marketingOptIn?: boolean;
    }) => {
      const data = await apiFetch<{ user: PublicUser; token: string }>('/api/auth/register', {
        method: 'POST',
        json: payload,
      });
      await applySession(data);
    },
    [applySession]
  );

  const loginWithGoogle = useCallback(
    async (idToken: string) => {
      const data = await apiFetch<{ user: PublicUser; token: string }>('/api/auth/firebase', {
        method: 'POST',
        json: { idToken },
      });
      await applySession(data);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on sign out
    }
    await signOutFirebase();
    setApiToken(null);
    setUser(null);
    setSellerStatus(null);
    setUnreadNotifications(0);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        sellerStatus,
        unreadNotifications,
        loading,
        refreshAuth: () => refreshAuth(false),
        login,
        verifyMfaLogin,
        register,
        loginWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
