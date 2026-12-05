'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ApiError, type PaginationMeta } from '@/lib/api';
import {
  fetchNotifications,
  fetchUnreadCount,
  getNotificationUrl,
  isUnread,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/notifications';
import { NotificationItem } from '@/components/NotificationItem';
import { Button, Card, EmptyState, PageHeader, Pagination, SkeletonBlock } from '@/components/ui';
import type { NotificationItem as NotificationItemType } from '@/types/api';

export default function NotificationsPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<NotificationItemType[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  // Nomor urut permintaan: respons lama yang tiba belakangan
  // (ganti halaman cepat-cepat) tidak boleh menimpa yang baru.
  const requestRef = useRef(0);

  const loadNotifications = useCallback(async (targetPage: number, targetPerPage: number) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const [{ items: latest, meta: latestMeta }, count] = await Promise.all([
        fetchNotifications(targetPage, targetPerPage),
        fetchUnreadCount().catch(() => null),
      ]);
      if (requestRef.current !== requestId) return;

      // Halaman bisa menjadi kosong bila isinya berubah; mundur satu
      // halaman daripada menampilkan daftar kosong yang membingungkan.
      if (latest.length === 0 && latestMeta && latestMeta.total > 0 && targetPage > 1) {
        setPage(targetPage - 1);
        return;
      }

      setItems(latest);
      setMeta(latestMeta);
      if (count !== null) setUnreadCount(count);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      // Kegagalan memuat bukan berarti "belum ada notifikasi".
      setError(err instanceof ApiError ? err.message : 'Gagal memuat notifikasi.');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadNotifications(page, perPage);
  }, [user, isLoading, router, loadNotifications, page, perPage]);

  const handleSelect = async (notification: NotificationItemType) => {
    const url = getNotificationUrl(notification);
    if (isUnread(notification)) {
      setItems((prev) =>
        prev.map((n) => (n.id === notification.id ? { ...n, read_at: new Date().toISOString() } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await markNotificationRead(notification.id);
      } catch {
        // Navigasi tetap dilanjutkan; daftar akan disegarkan saat dimuat ulang.
      }
    }
    if (url) router.push(url);
  };

  const handleMarkAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    setError(null);
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menandai semua notifikasi dibaca.');
    } finally {
      setMarkingAll(false);
    }
  };

  if (isLoading) {
    return <div className="h-44 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  if (!user) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Akun"
        title="Notifikasi"
        description={
          unreadCount > 0
            ? `${unreadCount} notifikasi belum dibaca. Ketuk notifikasi untuk membuka tujuannya.`
            : 'Seluruh kabar pesanan dan rilis WarDrop kamu.'
        }
      >
        <Button
          variant="secondary"
          size="sm"
          onClick={handleMarkAll}
          disabled={markingAll || unreadCount === 0}
        >
          <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
          {markingAll ? 'Menandai…' : 'Tandai semua dibaca'}
        </Button>
      </PageHeader>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm text-red-800">{error}</p>
          <button
            type="button"
            onClick={() => loadNotifications(page, perPage)}
            className="mt-4 rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            Coba Lagi
          </button>
        </div>
      ) : (
        <Card className="overflow-hidden">
          {loading && items.length === 0 ? (
            <div className="space-y-4 px-5 py-5 sm:px-6" aria-busy="true" aria-label="Memuat notifikasi">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-start gap-3">
                  <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <SkeletonBlock className="h-3.5 w-48" />
                    <SkeletonBlock className="h-3 w-72 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="Belum ada notifikasi"
              description="Kabar tentang pesanan, pembayaran, dan rilis WarDrop akan muncul di sini."
            />
          ) : (
            <>
              <div className="divide-y divide-neutral-100" aria-busy={loading}>
                {items.map((notification) => (
                  <NotificationItem
                    key={String(notification.id)}
                    notification={notification}
                    onSelect={handleSelect}
                  />
                ))}
              </div>
              <Pagination
                meta={meta}
                onPageChange={setPage}
                onPerPageChange={(next) => {
                  setPerPage(next);
                  setPage(1);
                }}
                itemLabel="notifikasi"
                disabled={loading}
              />
            </>
          )}
        </Card>
      )}
    </div>
  );
}
