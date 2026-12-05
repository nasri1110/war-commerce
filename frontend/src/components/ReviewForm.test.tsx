import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import type { Review } from '@/types/api';
import { ReviewForm } from './ReviewForm';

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

const apiFetchMock = vi.mocked(apiFetch);

const existing: Review = {
  id: 7,
  user_id: 1,
  product_id: 3,
  order_item_id: 11,
  rating: 4,
  body: 'Nyaman dipakai.',
  image_url: null,
  status: 'visible',
  product: { id: 3, name: 'Kaos Uji', slug: 'kaos-uji' },
  created_at: '2026-12-05T10:00:00.000Z',
  updated_at: '2026-12-05T10:00:00.000Z',
};

describe('ReviewForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetchMock.mockResolvedValue({ success: true, message: 'OK', data: {}, meta: { server_time: '' } } as never);
  });

  it('menolak kirim tanpa rating bintang', async () => {
    render(<ReviewForm orderItemId={11} productName="Kaos Uji" />);
    fireEvent.click(screen.getByRole('button', { name: 'Kirim Ulasan' }));
    expect(await screen.findByText('Pilih rating bintang terlebih dahulu.')).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('mengirim ulasan baru dengan order_item_id dan rating terpilih', async () => {
    const onChanged = vi.fn();
    render(<ReviewForm orderItemId={11} productName="Kaos Uji" onChanged={onChanged} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Beri rating 5 dari 5' }));
    fireEvent.change(screen.getByPlaceholderText(/Bagaimana kualitas/), { target: { value: '  Mantap  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kirim Ulasan' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(apiFetchMock).toHaveBeenCalledWith('/reviews', {
      method: 'POST',
      body: JSON.stringify({ order_item_id: 11, rating: 5, body: 'Mantap', image_url: null }),
    });
  });

  it('menampilkan ulasan yang sudah ada dengan aksi ubah dan hapus', async () => {
    const onChanged = vi.fn();
    render(<ReviewForm orderItemId={11} productName="Kaos Uji" existingReview={existing} onChanged={onChanged} />);

    expect(screen.getByText('Ulasan Anda')).toBeInTheDocument();
    expect(screen.getByText('Nyaman dipakai.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Hapus/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Hapus' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(apiFetchMock).toHaveBeenCalledWith('/reviews/7', { method: 'DELETE' });
  });
});
