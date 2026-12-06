'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/format';
import {
  fetchNotifications,
  fetchUnreadCount,
  formatUnreadBadge,
  getNotificationUrl,
  isUnread,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/notifications';
import { NotificationItem } from '@/components/NotificationItem';
import type { NotificationItem as NotificationItemType } from '@/types/api';

const POLL_INTERVAL_MS = 30_000;
const DROPDOWN_PER_PAGE = 10;

/**
 * Lonceng notifikasi di header. Badge unread diperbarui lewat polling
 * 30 detik (hanya saat tab terlihat, mengikuti pola polling halaman
 * pesanan); daftar terbaru dimuat saat dropdown dibuka.
 */
export function NotificationBell() {
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationItemType[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const countLoadingRef = useRef(false);
  const listRequestRef = useRef(0);

  const userId = user?.id ?? null;

  const refreshUnreadCount = useCallback(async () => {
    // Cegah request tumpang-tindih dari polling (pola halaman pesanan).
    if (countLoadingRef.current) return;
    countLoadingRef.current = true;
    try {
      setUnreadCount(await fetchUnreadCount());
    } catch {
      // Polling yang gagal (jaringan sesaat) tidak menghapus badge terakhir;
      // putaran berikutnya akan mengoreksinya.
    } finally {
      countLoadingRef.current = false;
    }
  }, []);

  const loadList = useCallback(async () => {
    const requestId = ++listRequestRef.current;
    setLoadingList(true);
    setListError(null);
    try {
      const { items: latest } = await fetchNotifications(1, DROPDOWN_PER_PAGE);
      if (listRequestRef.current !== requestId) return;
      setItems(latest);
    } catch (err) {
      if (listRequestRef.current !== requestId) return;
      setListError(err instanceof ApiError ? err.message : 'Gagal memuat notifikasi.');
    } finally {
      if (listRequestRef.current === requestId) setLoadingList(false);
    }
  }, []);

  // Sesi berubah (login/logout/ganti akun): reset tampilan agar badge
  // pengguna sebelumnya tidak terbawa.
  useEffect(() => {
    setOpen(false);
    setUnreadCount(0);
    setItems([]);
    setListError(null);
    setActionError(null);
  }, [userId]);

  // Polling unread-count selama login; berhenti saat logout/unmount.
  useEffect(() => {
    if (!userId) return undefined;
    refreshUnreadCount();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshUnreadCount();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, refreshUnreadCount]);

  // Tutup saat klik di luar atau tombol Escape; Escape mengembalikan fokus ke lonceng.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const badgeLabel = formatUnreadBadge(unreadCount);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setActionError(null);
      loadList();
      refreshUnreadCount();
    }
  };

  const handleSelect = async (notification: NotificationItemType) => {
    const url = getNotificationUrl(notification);
    if (isUnread(notification)) {
      // Optimistic: badge langsung turun; polling berikutnya mengoreksi bila gagal.
      setItems((prev) =>
        prev.map((n) => (n.id === notification.id ? { ...n, read_at: new Date().toISOString() } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await markNotificationRead(notification.id);
      } catch {
        // Navigasi tetap dilanjutkan; status dibaca akan disegarkan polling.
      }
    }
    if (url) {
      setOpen(false);
      router.push(url);
    }
  };

  const handleMarkAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso })));
      setUnreadCount(0);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Gagal menandai semua notifikasi dibaca.');
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggleOpen}
        aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : 'Notifikasi'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="notification-panel"
        className={cn(
          'relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-500 transition-colors hover:border-neutral-900 hover:text-neutral-950',
          open && 'border-neutral-900 text-neutral-950',
        )}
      >
        <Bell className="h-3.5 w-3.5" />
        {badgeLabel && (
          <span
            aria-hidden="true"
            className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-neutral-950 px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white"
          >
            {badgeLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          id="notification-panel"
          role="dialog"
          aria-label="Notifikasi terbaru"
          className="fixed inset-x-4 top-[4.25rem] z-50 animate-scale-in overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-lift sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3">
            <p className="font-display text-sm font-semibold tracking-tight text-neutral-950">
              Notifikasi
              {unreadCount > 0 && (
                <span className="ml-2 rounded-full bg-brass-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none text-brass-800">
                  {unreadCount} baru
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={markingAll || unreadCount === 0}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
              {markingAll ? 'Menandai…' : 'Tandai semua dibaca'}
            </button>
          </div>

          {actionError && (
            <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2.5 text-xs text-red-800">
              {actionError}
            </p>
          )}

          <div className="max-h-[min(60vh,420px)] overflow-y-auto">
            {loadingList ? (
              <div className="space-y-3 px-4 py-4" aria-busy="true" aria-label="Memuat notifikasi">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-neutral-200/70" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-40 animate-pulse rounded bg-neutral-200/70" />
                      <div className="h-3 w-56 animate-pulse rounded bg-neutral-200/70" />
                    </div>
                  </div>
                ))}
              </div>
            ) : listError ? (
              <div className="px-4 py-6 text-center">
                <p className="text-sm text-red-800">{listError}</p>
                <button
                  type="button"
                  onClick={loadList}
                  className="mt-3 rounded bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  Coba Lagi
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 ring-1 ring-neutral-200">
                  <Bell className="h-5 w-5 text-neutral-400" strokeWidth={1.75} />
                </span>
                <p className="mt-3 text-sm font-medium text-neutral-900">Belum ada notifikasi</p>
                <p className="mt-1 text-xs text-neutral-500">
                  Kabar pesanan dan rilis akan muncul di sini.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {items.map((notification) => (
                  <NotificationItem
                    key={String(notification.id)}
                    notification={notification}
                    onSelect={handleSelect}
                    variant="compact"
                  />
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-neutral-100 px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-neutral-700 transition-colors hover:text-neutral-950"
            >
              Lihat semua notifikasi
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
