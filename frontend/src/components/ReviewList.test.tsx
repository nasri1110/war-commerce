import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import type { PublicReview, ReviewSummary } from '@/types/api';
import { ReviewList } from './ReviewList';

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

const summary: ReviewSummary = {
  average: 4.5,
  count: 2,
  distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 1 },
};

const reviews: PublicReview[] = [
  {
    id: 2,
    rating: 5,
    body: '<script>alert(1)</script>Bahan adem dan jahitan rapi.',
    image_url: null,
    buyer_name: 'Budi S***',
    created_at: '2026-12-05T10:00:00.000Z',
    updated_at: '2026-12-05T10:00:00.000Z',
  },
  {
    id: 1,
    rating: 4,
    body: 'Ukuran pas.',
    image_url: null,
    buyer_name: 'Sari W***',
    created_at: '2026-12-04T10:00:00.000Z',
    updated_at: '2026-12-04T10:00:00.000Z',
  },
];

function mockListResponse() {
  apiFetchMock.mockResolvedValue({
    success: true,
    message: 'OK',
    data: { data: reviews },
    meta: {
      server_time: '2026-12-05T10:00:00.000Z',
      pagination: { current_page: 1, last_page: 1, per_page: 10, total: 2, from: 1, to: 2 },
      review_summary: summary,
    },
  } as never);
}

describe('ReviewList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('menampilkan ringkasan rata-rata, jumlah, dan daftar ulasan tersamar', async () => {
    mockListResponse();
    render(<ReviewList slug="kaos-uji" summary={summary} />);

    await waitFor(() => expect(screen.getByText('Budi S***')).toBeInTheDocument());
    expect(screen.getByText('Sari W***')).toBeInTheDocument();
    expect(screen.getByText('4,5')).toBeInTheDocument();
    expect(screen.getByText('2 ulasan')).toBeInTheDocument();
    expect(apiFetchMock).toHaveBeenCalledWith('/products/kaos-uji/reviews?page=1&per_page=10');
  });

  it('merender teks ulasan sebagai teks, bukan HTML (anti-XSS)', async () => {
    mockListResponse();
    const { container } = render(<ReviewList slug="kaos-uji" summary={summary} />);

    await waitFor(() => expect(screen.getByText(/Bahan adem/)).toBeInTheDocument());
    // Tag script dari teks ulasan tidak boleh menjadi elemen DOM.
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>Bahan adem/)).toBeInTheDocument();
  });

  it('menampilkan keadaan kosong saat belum ada ulasan', async () => {
    apiFetchMock.mockResolvedValue({
      success: true,
      message: 'OK',
      data: { data: [] },
      meta: {
        server_time: '2026-12-05T10:00:00.000Z',
        pagination: { current_page: 1, last_page: 1, per_page: 10, total: 0, from: null, to: null },
        review_summary: { average: null, count: 0, distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } },
      },
    } as never);
    render(<ReviewList slug="kaos-uji" />);

    await waitFor(() => expect(screen.getByText('Belum ada ulasan')).toBeInTheDocument());
  });
});
