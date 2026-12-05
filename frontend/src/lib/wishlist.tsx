'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { apiFetch, type PaginationMeta } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { WishlistItem } from '@/types/api';

/**
 * Store wishlist ringan berbasis singleton modul (pola yang sama dipakai
 * AuthContext untuk sesi, tapi tanpa provider baru di layout): daftar
 * product_id dimuat sekali per user dari /wishlist/ids, lalu semua
 * WishlistButton + badge Navbar membaca state yang sama.
 *
 * Toggle bersifat optimistis: state berubah seketika, dan dikembalikan
 * (rollback) bila request gagal agar UI tidak berbohong.
 */

interface WishlistState {
  ids: ReadonlySet<number>;
  loadedForUserId: number | null;
  loading: boolean;
}

let state: WishlistState = { ids: new Set(), loadedForUserId: null, loading: false };
const listeners = new Set<() => void>();
let loadPromise: Promise<void> | null = null;

function emit(next: WishlistState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): WishlistState {
  return state;
}

function getServerSnapshot(): WishlistState {
  return state;
}

async function loadIds(userId: number): Promise<void> {
  if (state.loadedForUserId === userId) return;
  if (loadPromise) return loadPromise;

  emit({ ...state, loading: true });
  loadPromise = (async () => {
    try {
      const res = await apiFetch<number[]>('/wishlist/ids');
      const ids = Array.isArray(res.data)
        ? res.data.filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
        : [];
      // Sesi bisa berganti saat request berjalan; hasil user lama dibuang.
      if (state.loadedForUserId !== null && state.loadedForUserId !== userId) return;
      emit({ ids: new Set(ids), loadedForUserId: userId, loading: false });
    } catch {
      // Gagal memuat bukan berarti wishlist kosong permanen: tandai belum
      // termuat agar percobaan berikutnya (render ulang) bisa mengulang.
      emit({ ids: new Set(), loadedForUserId: null, loading: false });
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

/** Bersihkan state saat logout / ganti user agar hati user lama tidak bocor. */
function resetWishlist() {
  if (state.ids.size === 0 && state.loadedForUserId === null && !state.loading) return;
  emit({ ids: new Set(), loadedForUserId: null, loading: false });
}

/**
 * Toggle satu produk. Melempar error bila request gagal (setelah
 * rollback) agar pemanggil bisa menampilkan pesan.
 */
export async function toggleWishlist(productId: number): Promise<boolean> {
  const wasActive = state.ids.has(productId);
  const optimistic = new Set(state.ids);
  if (wasActive) {
    optimistic.delete(productId);
  } else {
    optimistic.add(productId);
  }
  emit({ ...state, ids: optimistic });

  try {
    if (wasActive) {
      await apiFetch(`/wishlist/items/${productId}`, { method: 'DELETE' });
    } else {
      await apiFetch('/wishlist/items', {
        method: 'POST',
        body: JSON.stringify({ product_id: productId }),
      });
    }
    return !wasActive;
  } catch (err) {
    // Rollback ke state sebelum toggle.
    const rolledBack = new Set(state.ids);
    if (wasActive) {
      rolledBack.add(productId);
    } else {
      rolledBack.delete(productId);
    }
    emit({ ...state, ids: rolledBack });
    throw err;
  }
}

/** Hapus dari wishlist tanpa toggle (dipakai halaman wishlist). */
export async function removeFromWishlist(productId: number): Promise<void> {
  if (state.ids.has(productId)) {
    await toggleWishlist(productId);
    return;
  }
  await apiFetch(`/wishlist/items/${productId}`, { method: 'DELETE' });
}

export interface WishlistPage {
  items: WishlistItem[];
  meta: PaginationMeta | null;
}

/** Daftar wishlist terpaginasi; mengikuti pola fetchNotifications. */
export async function fetchWishlist(page = 1, perPage = 12): Promise<WishlistPage> {
  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
  const res = await apiFetch<{ data: WishlistItem[] }>(`/wishlist?${params.toString()}`);

  const payload: unknown = res.data;
  const items = Array.isArray(payload)
    ? (payload as WishlistItem[])
    : ((payload as { data?: WishlistItem[] } | null)?.data ?? []);

  let meta: PaginationMeta | null = res.meta.pagination ?? null;
  if (!meta && payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const p = payload as Record<string, unknown>;
    if (typeof p.current_page === 'number' && typeof p.last_page === 'number') {
      meta = {
        current_page: p.current_page,
        last_page: p.last_page,
        per_page: typeof p.per_page === 'number' ? p.per_page : perPage,
        total: typeof p.total === 'number' ? p.total : items.length,
        from: typeof p.from === 'number' ? p.from : null,
        to: typeof p.to === 'number' ? p.to : null,
      };
    }
  }

  // Samakan state hati dengan daftar yang baru dimuat.
  if (state.loadedForUserId !== null) {
    const merged = new Set(state.ids);
    items.forEach((item) => merged.add(item.product_id));
    emit({ ...state, ids: merged });
  }

  return { items, meta };
}

export interface UseWishlist {
  ids: ReadonlySet<number>;
  count: number;
  isLoading: boolean;
  isWishlisted: (productId: number) => boolean;
  toggle: (productId: number) => Promise<boolean>;
  remove: (productId: number) => Promise<void>;
}

export function useWishlist(): UseWishlist {
  const { user, isLoading: authLoading } = useAuth();
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (authLoading) return;
    if (userId === null) {
      resetWishlist();
      return;
    }
    if (snapshot.loadedForUserId !== userId && !snapshot.loading) {
      // Ganti user: buang state user sebelumnya sebelum memuat ulang.
      if (snapshot.loadedForUserId !== null) resetWishlist();
      void loadIds(userId);
    }
  }, [authLoading, userId, snapshot.loadedForUserId, snapshot.loading]);

  const isWishlisted = useCallback((productId: number) => snapshot.ids.has(productId), [snapshot.ids]);
  const toggle = useCallback((productId: number) => toggleWishlist(productId), []);
  const remove = useCallback((productId: number) => removeFromWishlist(productId), []);

  return {
    ids: snapshot.ids,
    count: userId === null ? 0 : snapshot.ids.size,
    isLoading: snapshot.loading,
    isWishlisted,
    toggle,
    remove,
  };
}
