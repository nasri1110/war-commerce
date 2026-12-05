'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { useWishlist } from '@/lib/wishlist';

interface WishlistButtonProps {
  productId: number;
  productName?: string;
  /** Tampilkan label teks di samping hati (mis. di halaman detail). */
  showLabel?: boolean;
  className?: string;
  onError?: (message: string) => void;
}

/**
 * Tombol hati wishlist. Tamu yang mengklik diarahkan ke /login
 * (pola yang sama dengan tombol tambah ke tas). Toggle optimistis
 * dengan rollback ditangani store di lib/wishlist.
 */
export function WishlistButton({ productId, productName, showLabel = false, className, onError }: WishlistButtonProps) {
  const { user } = useAuth();
  const { isWishlisted, toggle } = useWishlist();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const active = isWishlisted(productId);
  const label = active
    ? `Hapus ${productName ?? 'produk'} dari wishlist`
    : `Simpan ${productName ?? 'produk'} ke wishlist`;

  const handleClick = async (event: React.MouseEvent) => {
    // Aman dipasang di dalam kartu yang bisa diklik.
    event.preventDefault();
    event.stopPropagation();

    if (!user) {
      router.push('/login');
      return;
    }
    if (busy) return;

    setBusy(true);
    try {
      await toggle(productId);
    } catch {
      onError?.('Gagal memperbarui wishlist. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded border transition-colors disabled:opacity-50',
        showLabel ? 'px-3.5 py-3.5 text-sm font-medium' : 'h-8 w-8',
        active
          ? 'border-red-200 bg-red-50 text-red-600 hover:border-red-300'
          : 'border-neutral-300 bg-white text-neutral-500 hover:border-neutral-950 hover:text-neutral-950',
        className,
      )}
    >
      <Heart className={showLabel ? 'h-4 w-4' : 'h-4 w-4'} fill={active ? 'currentColor' : 'none'} strokeWidth={2} />
      {showLabel && <span>{active ? 'Tersimpan' : 'Wishlist'}</span>}
    </button>
  );
}
