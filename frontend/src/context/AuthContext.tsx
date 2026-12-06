'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  ApiError,
  ensureFreshAccessToken,
  getStoredToken,
  setStoredSession,
  TOKEN_REFRESHED_EVENT,
  UNAUTHORIZED_EVENT,
  type TokenPair,
} from '@/lib/api';
import type { CartSummary, User } from '@/types/api';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  cart: CartSummary | null;
  isLoading: boolean;
  setSession: (pair: TokenPair, user: User) => Promise<void>;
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
    setStoredSession(null);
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
      // Sesi dibersihkan saat request berjalan (mis. logout): hasil lama
      // tidak boleh menghidupkan sesi. Token yang berubah karena refresh
      // otomatis tetap sesi yang sama (pengguna sama), jadi pakai token
      // terbaru dari storage.
      const current = getStoredToken();
      if (!current) return;
      setToken(current);
      setUser(res.data.user);
      await refreshCart(current);
    } catch (err) {
      if (!getStoredToken()) return;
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

  // Access token diperbarui diam-diam oleh apiFetch (refresh otomatis):
  // sinkronkan state token & keranjang dengan token baru.
  useEffect(() => {
    const onRefreshed = () => {
      const current = getStoredToken();
      setToken(current);
      if (current) {
        void refreshCart(current);
      }
    };
    window.addEventListener(TOKEN_REFRESHED_EVENT, onRefreshed);
    return () => window.removeEventListener(TOKEN_REFRESHED_EVENT, onRefreshed);
  }, [refreshCart]);

  // Refresh proaktif: perbarui access token sebelum kedaluwarsa agar
  // alur war/checkout tidak pernah menabrak token mati di tengah jalan.
  useEffect(() => {
    const timer = setInterval(() => {
      void ensureFreshAccessToken();
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const setSession = useCallback(
    async (pair: TokenPair, newUser: User) => {
      setStoredSession(pair);
      setToken(pair.token);
      setUser(newUser);
      await refreshCart(pair.token);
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
