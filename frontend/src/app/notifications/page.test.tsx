import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import type { NotificationItem, User } from '@/types/api';
import NotificationsPage from './page';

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

const item: NotificationItem = {
  id: 'notif-1',
  type: 'order.approved',
  data: {
    title: 'Pesanan disetujui',
    message: 'Pesanan WD-1 disetujui admin.',
    url: '/orders/WD-1',
    order_number: 'WD-1',
  },
  read_at: null,
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
};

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

function mockApi(items: NotificationItem[] = [item], count = 1) {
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
          pagination: {
            current_page: 1,
            last_page: 3,
            per_page: 15,
            total: 40,
            from: 1,
            to: items.length,
          },
        },
      } as never;
    }
    return { success: true, message: 'OK', data: {}, meta: { server_time: '' } } as never;
  });
}

describe('NotificationsPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    apiFetchMock.mockReset();
    mockAuth(user);
    mockApi();
  });

  it('mengarahkan ke login bila belum masuk', async () => {
    mockAuth(null);
    render(<NotificationsPage />);
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/login'));
  });

  it('menampilkan daftar notifikasi dengan paginasi', async () => {
    render(<NotificationsPage />);

    expect(await screen.findByText('Pesanan disetujui')).toBeInTheDocument();
    expect(screen.getByText('5 menit lalu')).toBeInTheDocument();
    expect(screen.getByText(/1 notifikasi belum dibaca/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Halaman 2' })).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith('/notifications?page=1&per_page=15');
  });

  it('ganti halaman memuat halaman berikutnya', async () => {
    render(<NotificationsPage />);
    await screen.findByText('Pesanan disetujui');

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications?page=2&per_page=15'),
    );
  });

  it('klik item menandai dibaca lalu navigasi ke url notifikasi', async () => {
    render(<NotificationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Pesanan disetujui/ }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications/notif-1/read', { method: 'POST' }),
    );
    expect(pushMock).toHaveBeenCalledWith('/orders/WD-1');
  });

  it('"Tandai semua dibaca" memanggil read-all', async () => {
    render(<NotificationsPage />);
    await screen.findByText('Pesanan disetujui');

    fireEvent.click(screen.getByRole('button', { name: 'Tandai semua dibaca' }));

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith('/notifications/read-all', { method: 'POST' }),
    );
  });

  it('menampilkan empty state bila tidak ada notifikasi', async () => {
    mockApi([], 0);
    render(<NotificationsPage />);
    expect(await screen.findByText('Belum ada notifikasi')).toBeInTheDocument();
  });
});
