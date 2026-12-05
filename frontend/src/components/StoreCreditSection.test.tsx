import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from '@/lib/api';
import { StoreCreditSection } from './StoreCreditSection';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status = 500,
      public errorCode = 'API_ERROR',
      public errors: Record<string, string[]> = {},
    ) {
      super(message);
    }
  },
}));

const apiFetchMock = vi.mocked(apiFetch);

const envelope = (data: unknown, pagination?: unknown) => ({
  success: true,
  message: 'OK',
  data,
  meta: { server_time: new Date().toISOString(), ...(pagination ? { pagination } : {}) },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('StoreCreditSection', () => {
  it('menampilkan saldo dan riwayat kredit/debit dari GET /wallet', async () => {
    apiFetchMock.mockResolvedValueOnce(
      envelope(
        {
          store_credit_balance: 75000,
          transactions: {
            data: [
              {
                id: 1,
                type: 'refund',
                amount: 100000,
                balance_after: 100000,
                description: 'Refund pesanan WD-1',
                order: { id: 9, order_number: 'WD-1' },
                created_at: '2026-12-05T10:00:00Z',
              },
              {
                id: 2,
                type: 'checkout',
                amount: -25000,
                balance_after: 75000,
                description: 'Dipakai saat checkout',
                order: { id: 10, order_number: 'WD-2' },
                created_at: '2026-12-05T11:00:00Z',
              },
            ],
            current_page: 1,
            last_page: 1,
            per_page: 10,
            total: 2,
            from: 1,
            to: 2,
          },
        },
        { current_page: 1, last_page: 1, per_page: 10, total: 2, from: 1, to: 2 },
      ) as never,
    );

    render(<StoreCreditSection />);

    expect(await screen.findByText('Refund pesanan WD-1')).toBeInTheDocument();
    expect(screen.getByText('Dipakai saat checkout')).toBeInTheDocument();
    expect(screen.getByText(/75\.000/)).toBeInTheDocument();
    expect(screen.getByText(/\+.*100\.000/)).toBeInTheDocument();
    expect(screen.getByText(/-.*25\.000/)).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith('/wallet?page=1&per_page=10');
  });

  it('menampilkan keadaan kosong bila belum ada transaksi', async () => {
    apiFetchMock.mockResolvedValueOnce(
      envelope({ store_credit_balance: 0, transactions: { data: [] } }) as never,
    );

    render(<StoreCreditSection />);

    expect(await screen.findByText(/Belum ada transaksi saldo/)).toBeInTheDocument();
  });

  it('menampilkan pesan error server dengan opsi coba lagi', async () => {
    apiFetchMock.mockRejectedValueOnce(new ApiError('Saldo tidak tersedia.', 500) as never);

    render(<StoreCreditSection />);

    expect(await screen.findByText('Saldo tidak tersedia.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coba Lagi' })).toBeInTheDocument();
  });
});
