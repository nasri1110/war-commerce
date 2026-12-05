import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import type { NotificationItem } from '@/types/api';
import {
  fetchNotifications,
  fetchUnreadCount,
  formatUnreadBadge,
  getNotificationMessage,
  getNotificationTitle,
  getNotificationUrl,
  isUnread,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

const apiFetchMock = vi.mocked(apiFetch);

const sample: NotificationItem = {
  id: 'notif-1',
  type: 'order.approved',
  data: {
    title: 'Pesanan disetujui',
    message: 'Pesanan WD-1 disetujui admin. Silakan bayar.',
    url: '/orders/WD-1',
    order_number: 'WD-1',
  },
  read_at: null,
  created_at: '2026-12-05T11:55:00.000Z',
};

const envelope = (data: unknown, pagination?: unknown) =>
  ({
    success: true,
    message: 'OK',
    data,
    meta: { server_time: '2026-12-05T12:00:00Z', ...(pagination ? { pagination } : {}) },
  }) as never;

describe('fetchNotifications', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('membaca item dari data.data dan paginasi dari meta.pagination (pola daftar admin)', async () => {
    const pagination = { current_page: 2, last_page: 4, per_page: 15, total: 52, from: 16, to: 30 };
    apiFetchMock.mockResolvedValue(envelope({ data: [sample] }, pagination));

    const result = await fetchNotifications(2, 15);

    expect(apiFetchMock).toHaveBeenCalledWith('/notifications?page=2&per_page=15');
    expect(result.items).toEqual([sample]);
    expect(result.meta).toEqual(pagination);
  });

  it('tetap membaca daftar bila data berupa array langsung', async () => {
    apiFetchMock.mockResolvedValue(envelope([sample]));

    const result = await fetchNotifications();

    expect(result.items).toEqual([sample]);
    expect(result.meta).toBeNull();
  });

  it('daftar kosong bila data tidak memuat item', async () => {
    apiFetchMock.mockResolvedValue(envelope({ data: [] }));

    const result = await fetchNotifications(1, 10);

    expect(result.items).toEqual([]);
  });
});

describe('fetchUnreadCount', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('mengembalikan count dari data', async () => {
    apiFetchMock.mockResolvedValue(envelope({ count: 7 }));
    await expect(fetchUnreadCount()).resolves.toBe(7);
    expect(apiFetchMock).toHaveBeenCalledWith('/notifications/unread-count');
  });

  it('count hilang/invalid/negatif menjadi 0', async () => {
    apiFetchMock.mockResolvedValue(envelope({}));
    await expect(fetchUnreadCount()).resolves.toBe(0);

    apiFetchMock.mockResolvedValue(envelope({ count: 'banyak' }));
    await expect(fetchUnreadCount()).resolves.toBe(0);

    apiFetchMock.mockResolvedValue(envelope({ count: -3 }));
    await expect(fetchUnreadCount()).resolves.toBe(0);
  });
});

describe('mark read', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(envelope({}));
  });

  it('markNotificationRead POST ke /notifications/{id}/read dengan id ter-encode', async () => {
    await markNotificationRead('abc/123');
    expect(apiFetchMock).toHaveBeenCalledWith('/notifications/abc%2F123/read', { method: 'POST' });
  });

  it('markAllNotificationsRead POST ke /notifications/read-all', async () => {
    await markAllNotificationsRead();
    expect(apiFetchMock).toHaveBeenCalledWith('/notifications/read-all', { method: 'POST' });
  });
});

describe('helper tampilan notifikasi', () => {
  it('isUnread berdasarkan read_at', () => {
    expect(isUnread(sample)).toBe(true);
    expect(isUnread({ ...sample, read_at: '2026-12-05T12:00:00Z' })).toBe(false);
  });

  it('judul dan pesan memakai data, dengan fallback aman', () => {
    expect(getNotificationTitle(sample)).toBe('Pesanan disetujui');
    expect(getNotificationMessage(sample)).toBe('Pesanan WD-1 disetujui admin. Silakan bayar.');
    expect(getNotificationTitle({ ...sample, data: {} })).toBe('Notifikasi');
    expect(getNotificationMessage({ ...sample, data: {} })).toBe('');
    expect(getNotificationTitle({ ...sample, data: { title: '   ' } })).toBe('Notifikasi');
  });

  it('URL hanya diterima bila relatif terhadap aplikasi', () => {
    expect(getNotificationUrl(sample)).toBe('/orders/WD-1');
    expect(getNotificationUrl({ ...sample, data: { url: '/admin' } })).toBe('/admin');
    expect(getNotificationUrl({ ...sample, data: { url: 'https://situs-jahat.example/x' } })).toBeNull();
    expect(getNotificationUrl({ ...sample, data: { url: '//situs-jahat.example/x' } })).toBeNull();
    expect(getNotificationUrl({ ...sample, data: { url: '/\\situs-jahat.example' } })).toBeNull();
    expect(getNotificationUrl({ ...sample, data: { url: '' } })).toBeNull();
    expect(getNotificationUrl({ ...sample, data: {} })).toBeNull();
  });

  it('formatUnreadBadge menyembunyikan nol dan membatasi 99+', () => {
    expect(formatUnreadBadge(0)).toBe('');
    expect(formatUnreadBadge(-1)).toBe('');
    expect(formatUnreadBadge(1)).toBe('1');
    expect(formatUnreadBadge(99)).toBe('99');
    expect(formatUnreadBadge(100)).toBe('99+');
    expect(formatUnreadBadge(250)).toBe('99+');
  });
});
