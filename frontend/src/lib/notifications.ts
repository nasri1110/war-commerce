import { apiFetch, type PaginationMeta } from '@/lib/api';
import type { NotificationItem } from '@/types/api';

export interface NotificationsPage {
  items: NotificationItem[];
  meta: PaginationMeta | null;
}

/**
 * Daftar notifikasi terpaginasi. Mengikuti pola pembacaan daftar admin
 * (produk/pesanan): item di `data.data`, paginasi di `meta.pagination`.
 * Bentuk array langsung juga diterima sebagai jaga-jaga.
 */
export async function fetchNotifications(page = 1, perPage = 15): Promise<NotificationsPage> {
  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
  const res = await apiFetch<{ data: NotificationItem[] }>(`/notifications?${params.toString()}`);

  const payload: unknown = res.data;
  const items = Array.isArray(payload)
    ? (payload as NotificationItem[])
    : ((payload as { data?: NotificationItem[] } | null)?.data ?? []);

  let meta: PaginationMeta | null = res.meta.pagination ?? null;
  if (!meta && payload && typeof payload === 'object' && !Array.isArray(payload)) {
    // Fallback bila paginasi ikut terbungkus di payload (gaya paginator Laravel).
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

  return { items, meta };
}

export async function fetchUnreadCount(): Promise<number> {
  const res = await apiFetch<{ count: number }>('/notifications/unread-count');
  const count = (res.data as { count?: unknown } | null)?.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

export async function markNotificationRead(id: string | number): Promise<void> {
  await apiFetch(`/notifications/${encodeURIComponent(String(id))}/read`, { method: 'POST' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiFetch('/notifications/read-all', { method: 'POST' });
}

export function isUnread(notification: NotificationItem): boolean {
  return !notification.read_at;
}

export function getNotificationTitle(notification: NotificationItem): string {
  const title = notification.data?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : 'Notifikasi';
}

export function getNotificationMessage(notification: NotificationItem): string {
  const message = notification.data?.message;
  return typeof message === 'string' ? message.trim() : '';
}

/**
 * URL tujuan klik hanya diterima bila relatif terhadap aplikasi ini.
 * URL absolut/protocol-relative ditolak agar data notifikasi tidak bisa
 * mengarahkan pengguna ke situs luar (open redirect).
 */
export function getNotificationUrl(notification: NotificationItem): string | null {
  const url = notification.data?.url;
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
  return trimmed;
}

/** Label badge lonceng: kosong bila nol, dibatasi "99+". */
export function formatUnreadBadge(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}
