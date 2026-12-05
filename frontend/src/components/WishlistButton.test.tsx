import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/context/AuthContext';
import { useWishlist } from '@/lib/wishlist';
import type { User } from '@/types/api';
import { WishlistButton } from './WishlistButton';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/lib/wishlist', () => ({
  useWishlist: vi.fn(),
}));

const useAuthMock = vi.mocked(useAuth);
const useWishlistMock = vi.mocked(useWishlist);

const user: User = {
  id: 1,
  name: 'Pembeli Uji',
  email: 'pembeli@wardrop.test',
  phone: null,
  role: 'user',
  is_cod_blocked: false,
  is_active: true,
};

function mockWishlist(active: boolean, toggle = vi.fn().mockResolvedValue(!active)) {
  useWishlistMock.mockReturnValue({
    ids: new Set(active ? [7] : []),
    count: active ? 1 : 0,
    isLoading: false,
    isWishlisted: (productId: number) => active && productId === 7,
    toggle,
    remove: vi.fn().mockResolvedValue(undefined),
  });
  return toggle;
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthMock.mockReturnValue({
    user,
    token: 'token-uji',
    cart: null,
    isLoading: false,
    setSession: vi.fn(),
    refreshMe: vi.fn(),
    refreshCart: vi.fn(),
    logout: vi.fn(),
  });
});

describe('WishlistButton', () => {
  it('tamu yang mengklik hati diarahkan ke /login', () => {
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
    const toggle = mockWishlist(false);

    render(<WishlistButton productId={7} productName="Kaos Uji" />);
    fireEvent.click(screen.getByRole('button', { name: /simpan kaos uji ke wishlist/i }));

    expect(pushMock).toHaveBeenCalledWith('/login');
    expect(toggle).not.toHaveBeenCalled();
  });

  it('produk tersimpan menampilkan aria-pressed dan label hapus', () => {
    mockWishlist(true);

    render(<WishlistButton productId={7} productName="Kaos Uji" />);
    const button = screen.getByRole('button', { name: /hapus kaos uji dari wishlist/i });

    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('klik user login memanggil toggle dengan product id', async () => {
    const toggle = mockWishlist(false);

    render(<WishlistButton productId={7} productName="Kaos Uji" />);
    fireEvent.click(screen.getByRole('button', { name: /simpan kaos uji ke wishlist/i }));

    await waitFor(() => expect(toggle).toHaveBeenCalledWith(7));
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('kegagalan toggle diteruskan ke onError', async () => {
    const toggle = vi.fn().mockRejectedValue(new Error('gagal'));
    mockWishlist(false, toggle);
    const onError = vi.fn();

    render(<WishlistButton productId={7} productName="Kaos Uji" onError={onError} />);
    fireEvent.click(screen.getByRole('button', { name: /simpan kaos uji ke wishlist/i }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith('Gagal memperbarui wishlist. Coba lagi.'));
  });

  it('showLabel menampilkan teks Wishlist/Tersimpan', () => {
    mockWishlist(true);

    render(<WishlistButton productId={7} productName="Kaos Uji" showLabel />);

    expect(screen.getByText('Tersimpan')).toBeInTheDocument();
  });
});
