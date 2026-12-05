'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, ApiError, getStoredToken, setStoredToken, UNAUTHORIZED_EVENT } from '@/lib/api';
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

  const clearSession = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setCart(null);
  }, []);

  const refreshCart = useCallback(async (overrideToken?: string | null) => {
    const activeToken = overrideToken !== undefined ? overrideToken : getStoredToken();
    if (!activeToken) {
      setCart(null);
      return;
    }
    try {
      const res = await apiFetch<CartSummary>('/cart', { token: activeToken });
      // Token berubah (logout/login ulang) saat request berjalan: jangan timpa state sesi baru.
      if (getStoredToken() !== activeToken) return;
      setCart(res.data);
    } catch {
      if (getStoredToken() !== activeToken) return;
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
      // Sesi berubah saat request berjalan (mis. logout): hasil lama tidak boleh menghidupkan sesi.
      if (getStoredToken() !== stored) return;
      setToken(stored);
      setUser(res.data.user);
      await refreshCart(stored);
    } catch (err) {
      if (getStoredToken() !== stored) return;
      // Hanya 401 yang berarti token tidak berlaku. Kegagalan jaringan sesaat
      // tidak boleh menghapus token — sesi dicoba lagi pada muat berikutnya.
      if (err instanceof ApiError && err.status === 401) {
        clearSession();
      } else {
        setToken(null);
        setUser(null);
        setCart(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [refreshCart, clearSession]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  // Token kedaluwarsa di tengah sesi: apiFetch memberi tahu lewat event ini.
  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [clearSession]);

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
    clearSession();
  }, [clearSession]);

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
