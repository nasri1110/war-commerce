import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import type { NotificationItem, User } from '@/types/api';
import { NotificationBell } from './NotificationBell';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status = 500,
    ) {
      super(message);
    }
  },
}));

const useAuthMock = vi.mocked(useAuth);
const apiFetchMock = vi.mocked(apiFetch);

const user: User = {
  id: 1,
  name: 'Pembeli Uji',
  email: 'pembeli@wardrop.test',
  phone: null,
  role: 'user',
  is_cod_blocked: false,
  is_active: true,
};

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const unreadItem: NotificationItem = {
  id: 'notif-1',
  type: 'order.approved',
  data: {
    title: 'Pesanan disetujui',
    message: 'Pesanan WD-1 disetujui admin.',
    url: '/orders/WD-1',
    order_number: 'WD-1',
  },
  read_at: null,
  created_at: minutesAgo(5),
};

const readItem: NotificationItem = {
  id: 'notif-2',
  type: 'order.shipped',
  data: {
    title: 'Pesanan dikirim',
    message: 'Pesanan WD-0 sedang dalam perjalanan.',
    url: '/orders/WD-0',
    order_number: 'WD-0',
  },
  read_at: minutesAgo(60),
  created_at: minutesAgo(120),
};

const noUrlItem: NotificationItem = {
  id: 'notif-3',
  type: 'info',
  data: { title: 'Info rilis', message: 'Rilis baru minggu depan.' },
  read_at: null,
  created_at: minutesAgo(10),
};

function mockApi({
  count = 2,
  items = [unreadItem, readItem],
}: { count?: number; items?: NotificationItem[] } = {}) {
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path === '/notifications/unread-count') {
      return { success: true, message: 'OK', data: { count }, meta: { server_time: '' } } as never;
    }
    if (path.startsWith('/notifications?')) {
      return {
        success: true,
        message: 'OK',
        data: { data: items },
        meta: {
          server_time: '',
          pagination: { current_page: 1, last_page: 1, per_page: 10, total: items.length, from: 1, to: items.length },
        },
      } as never;
    }
    return { success: true, message: 'OK', data: {}, meta: { server_time: '' } } as never;
  });
}

function mockAuth(currentUser: User | null) {
  useAuthMock.mockReturnValue({
    user: currentUser,
    token: currentUser ? 'token-uji' : null,
    cart: null,
    isLoading: false,
    setSession: vi.fn(),
    refreshMe: vi.fn(),
    refreshCart: vi.fn(),
    logout: vi.fn(),
  } as never);
}

describe('NotificationBell', () => {
  beforeEach(() => {
    pushMock.mockReset();
    apiFetchMock.mockReset();
    mockAuth(user);
    mockApi();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tidak dirender dan tidak polling bila belum login', () => {
    mockAuth(null);
    const { container } = render(<NotificationBell />);
    expect(container).toBeEmptyDOMElement();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('menampilkan badge jumlah belum dibaca', async () => {
    render(<NotificationBell />);
    expect(await screen.findByText('2')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Notifikasi, 2 belum dibaca' }),
    ).toBeInTheDocument();
  });

  it('badge dibatasi 99+ dan disembunyikan bila nol', async () => {
    mockApi({ count: 150 });
    const { unmount } = render(<NotificationBell />);
    expect(await screen.findByText('99+')).toBeInTheDocument();
    unmount();

    mockApi({ count: 0 });
    render(<NotificationBell />);
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifikasi' })).toBeInTheDocument();
  });

  it('membuka dropdown berisi daftar notifikasi dengan waktu relatif', async () => {
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: /Notifikasi/ }));

    expect(await screen.findByText('Pesanan disetujui')).toBeInTheDocument();
    expect(screen.getByText('Pesanan dikirim')).toBeInTheDocument();
    expect(screen.getByText('5 menit lalu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lihat semua notifikasi' })).toHaveAttribute(
      'href',
      '/notifications',
    );
    expect(apiFetchMock).toHaveBeenCalledWith('/notifications?page=1&per_page=10');
  });

  it('klik notifikasi menandai dibaca lalu navigasi ke data.url', async () => {
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: /Notifikasi/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Pesanan disetujui/ }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications/notif-1/read', { method: 'POST' }),
    );
    expect(pushMock).toHaveBeenCalledWith('/orders/WD-1');
    // Badge langsung turun secara optimistic.
    expect(screen.queryByText('2')).not.toBeInTheDocument();
  });

  it('klik notifikasi tanpa url hanya menandai dibaca tanpa navigasi', async () => {
    mockApi({ count: 1, items: [noUrlItem] });
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: /Notifikasi/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Info rilis/ }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications/notif-3/read', { method: 'POST' }),
    );
    expect(pushMock).not.toHaveBeenCalled();
    // Dropdown tetap terbuka.
    expect(screen.getByText('Info rilis')).toBeInTheDocument();
  });

  it('"Tandai semua dibaca" memanggil read-all dan mengosongkan badge', async () => {
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: /Notifikasi/ }));
    await screen.findByText('Pesanan disetujui');

    fireEvent.click(screen.getByRole('button', { name: 'Tandai semua dibaca' }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications/read-all', { method: 'POST' }),
    );
    await waitFor(() => expect(screen.queryByText('2 baru')).not.toBeInTheDocument());
  });

  it('menutup dropdown dengan Escape dan klik di luar', async () => {
    render(<NotificationBell />);
    const bell = await screen.findByRole('button', { name: /Notifikasi/ });

    fireEvent.click(bell);
    expect(await screen.findByText('Pesanan disetujui')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Pesanan disetujui')).not.toBeInTheDocument());
    expect(bell).toHaveFocus();

    fireEvent.click(bell);
    expect(await screen.findByText('Pesanan disetujui')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByText('Pesanan disetujui')).not.toBeInTheDocument());
  });

  it('menampilkan empty state bila belum ada notifikasi', async () => {
    mockApi({ count: 0, items: [] });
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifikasi' }));
    expect(await screen.findByText('Belum ada notifikasi')).toBeInTheDocument();
  });

  it('polling unread-count setiap 30 detik selama login', async () => {
    vi.useFakeTimers();
    render(<NotificationBell />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const initialCalls = apiFetchMock.mock.calls.filter(
      ([path]) => path === '/notifications/unread-count',
    ).length;
    expect(initialCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    const afterPoll = apiFetchMock.mock.calls.filter(
      ([path]) => path === '/notifications/unread-count',
    ).length;
    expect(afterPoll).toBe(2);
  });
});
