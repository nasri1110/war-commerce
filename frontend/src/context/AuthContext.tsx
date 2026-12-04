'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api';
import type { CartSummary, User } from '@/types/api';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  cart: CartSummary | null;
  isLoading: boolean;
  setSession: (token: string, user: User) => Promise<void>;
  refreshMe: () => Promise<void>;
  refreshCart: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshCart = useCallback(async (overrideToken?: string | null) => {
    const activeToken = overrideToken !== undefined ? overrideToken : getStoredToken();
    if (!activeToken) {
      setCart(null);
      return;
    }
    try {
      const res = await apiFetch<CartSummary>('/cart', { token: activeToken });
      setCart(res.data);
    } catch {
      setCart(null);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const stored = getStoredToken();
    if (!stored) {
      setUser(null);
      setToken(null);
      setCart(null);
      setIsLoading(false);
      return;
    }

    try {
      const res = await apiFetch<{ user: User }>('/me', { token: stored });
      setToken(stored);
      setUser(res.data.user);
      await refreshCart(stored);
    } catch {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setCart(null);
    } finally {
      setIsLoading(false);
    }
  }, [refreshCart]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const setSession = useCallback(
    async (newToken: string, newUser: User) => {
      setStoredToken(newToken);
      setToken(newToken);
      setUser(newUser);
      await refreshCart(newToken);
    },
    [refreshCart],
  );

  const logout = useCallback(async () => {
    const current = getStoredToken();
    if (current) {
      try {
        await apiFetch('/auth/logout', { method: 'POST', token: current });
      } catch {
        // Ignore network errors on logout
      }
    }
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setCart(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        cart,
        isLoading,
        setSession,
        refreshMe,
        refreshCart,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
