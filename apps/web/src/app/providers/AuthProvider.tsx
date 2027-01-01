import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient, registerUnauthorizedHandler } from '../../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified?: boolean;
  onboardingCompleted?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  authenticated: boolean;
  checkingSession: boolean;
  sessionNotice: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  clearSessionNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const clearAuth = useCallback(() => {
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiClient.get('/users/me');
      if (res.data?.user) {
        setUser(res.data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
    registerUnauthorizedHandler(() => {
      clearAuth();
      setSessionNotice('Your session expired. Please sign in again.');
    });
  }, [refreshUser, clearAuth]);

  const login = async (email: string, password: string) => {
    setSessionNotice(null);
    const res = await apiClient.post('/auth/login', { email, password });
    queryClient.clear();
    setUser(res.data.user);
  };

  const register = async (name: string, email: string, password: string) => {
    setSessionNotice(null);
    const res = await apiClient.post('/auth/register', { name, email, password });
    queryClient.clear();
    setUser({ ...res.data.user, onboardingCompleted: false });
  };

  const logout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Clear local state even if backend session already expired
    }
    clearAuth();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authenticated: Boolean(user),
        checkingSession,
        sessionNotice,
        login,
        register,
        logout,
        refreshUser,
        clearSessionNotice: () => setSessionNotice(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
