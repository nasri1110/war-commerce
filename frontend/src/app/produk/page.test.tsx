import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, type PaginationMeta } from '@/lib/api';
import type { Category, Product } from '@/types/api';
import ProdukPage from './page';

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
      public status: number = 500,
    ) {
      super(message);
    }
  },
}));

vi.mock('@/components/WishlistButton', () => ({
  WishlistButton: () => null,
}));

const useAuthMock = vi.mocked(useAuth);
const apiFetchMock = vi.mocked(apiFetch);

const categories: Category[] = [
  { id: 1, name: 'Outerwear', slug: 'outerwear', products_count: 2 },
  { id: 2, name: 'Basic Tee', slug: 'basic-tee', products_count: 1 },
];

function makeProduct(id: number, name: string): Product {
  return {
    id,
    category_id: 1,
    category: categories[0],
    name,
    slug: `produk-${id}`,
    description: 'Deskripsi produk uji.',
    thumbnail_url: 'https://example.com/foto.jpg',
    is_active: true,
    variants: [
      {
        id: id * 10,
        sku: `SKU-${id}`,
        name: 'Default',
        price: 150000,
        weight_gram: 500,
        stock_regular: 7,
        is_active: true,
      },
    ],
    images: [{ id: id * 100, url: 'https://example.com/foto.jpg', sort_order: 0 }],
  };
}

const pageOneProducts = [makeProduct(1, 'Hoodie Midnight'), makeProduct(2, 'Kaos Polos')];

const metaPageOne: PaginationMeta = {
  current_page: 1,
  last_page: 2,
  per_page: 12,
  total: 20,
  from: 1,
  to: 12,
};

function envelope<T>(data: T, pagination?: PaginationMeta) {
  return {
    success: true,
    message: 'OK',
    data,
    meta: { server_time: '2026-12-06T00:00:00Z', ...(pagination ? { pagination } : {}) },
  };
}

function mockCatalogApi(products: Product[] = pageOneProducts, meta: PaginationMeta = metaPageOne) {
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path === '/categories') return envelope(categories) as never;
    if (path.startsWith('/products')) return envelope({ data: products }, meta) as never;
    throw new Error(`Path tidak terduga: ${path}`);
  });
}

function productCalls(): string[] {
  return apiFetchMock.mock.calls
    .map(([path]) => String(path))
    .filter((path) => path.startsWith('/products'));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  useAuthMock.mockReturnValue({
    user: null,
    token: null,
    cart: null,
    isLoading: false,
    setSession: vi.fn(),
    refreshMe: vi.fn(),
    refreshCart: vi.fn(),
    logout: vi.fn(),
  });
  mockCatalogApi();
});

describe('Halaman katalog /produk', () => {
  it('menampilkan produk, opsi kategori, dan info pagination', async () => {
    render(<ProdukPage />);

    expect(await screen.findByText('Hoodie Midnight')).toBeInTheDocument();
    expect(screen.getByText('Kaos Polos')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Outerwear (2)' })).toBeInTheDocument();
    expect(screen.getByText(/dari/)).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(productCalls()[0]).toContain('per_page=12');
    expect(productCalls()[0]).toContain('page=1');
  });

  it('pindah halaman meminta page berikutnya ke API', async () => {
    render(<ProdukPage />);
    await screen.findByText('Hoodie Midnight');

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 2' }));

    await waitFor(() => {
      expect(productCalls().some((path) => path.includes('page=2'))).toBe(true);
    });
  });

  it('pencarian di-debounce lalu dikirim sebagai parameter q', async () => {
    render(<ProdukPage />);
    await screen.findByText('Hoodie Midnight');

    fireEvent.change(screen.getByLabelText('Cari produk'), { target: { value: 'hoodie' } });

    // Sebelum debounce selesai, belum ada request pencarian.
    expect(productCalls().some((path) => path.includes('q=hoodie'))).toBe(false);

    await waitFor(
      () => {
        expect(productCalls().some((path) => path.includes('q=hoodie'))).toBe(true);
      },
      { timeout: 2000 },
    );
  });

  it('filter kategori dikirim sebagai slug dan kembali ke halaman 1', async () => {
    render(<ProdukPage />);
    await screen.findByText('Hoodie Midnight');

    fireEvent.change(screen.getByLabelText('Filter kategori'), { target: { value: 'outerwear' } });

    await waitFor(() => {
      const last = productCalls().at(-1) ?? '';
      expect(last).toContain('category=outerwear');
      expect(last).toContain('page=1');
    });
  });

  it('urutan termurah dikirim sebagai sort=price_asc', async () => {
    render(<ProdukPage />);
    await screen.findByText('Hoodie Midnight');

    fireEvent.change(screen.getByLabelText('Urutkan produk'), { target: { value: 'price_asc' } });

    await waitFor(() => {
      expect(productCalls().some((path) => path.includes('sort=price_asc'))).toBe(true);
    });
  });

  it('keadaan kosong menampilkan pesan sopan dan tombol reset mengembalikan filter', async () => {
    mockCatalogApi([], { ...metaPageOne, total: 0, last_page: 1, from: null, to: null });
    render(<ProdukPage />);

    expect(await screen.findByText('Tidak ada produk yang cocok')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter kategori'), { target: { value: 'outerwear' } });
    await waitFor(() => {
      expect(productCalls().some((path) => path.includes('category=outerwear'))).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset Filter/ }));

    await waitFor(() => {
      const last = productCalls().at(-1) ?? '';
      expect(last).not.toContain('category=');
      expect(last).toContain('sort=newest');
    });
    expect(screen.getByLabelText('Filter kategori')).toHaveValue('');
  });

  it('tamu yang menekan tombol Tas diarahkan ke login', async () => {
    render(<ProdukPage />);
    await screen.findByText('Hoodie Midnight');

    fireEvent.click(screen.getAllByRole('button', { name: /Tas/ })[0]);

    expect(pushMock).toHaveBeenCalledWith('/login');
  });
});
