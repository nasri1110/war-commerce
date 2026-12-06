import Link from 'next/link';
import { Plus } from 'lucide-react';
import { formatRupiah } from '@/lib/format';
import { WishlistButton } from '@/components/WishlistButton';
import { ProductCardCarousel } from '@/components/ui/ProductCardCarousel';
import type { Product } from '@/types/api';

interface ProductCardProps {
  product: Product;
  /** ID varian yang sedang ditambahkan ke tas (untuk status tombol). */
  busyVariantId: number | null;
  onAdd: (product: Product) => void;
  onError: (text: string) => void;
}

/**
 * Kartu produk katalog reguler — dipakai bersama oleh etalase landing
 * dan halaman katalog /produk agar tampilan dan perilaku (slider foto,
 * wishlist, tombol tas) selalu konsisten.
 */
export function ProductCard({ product, busyVariantId, onAdd, onError }: ProductCardProps) {
  const minPrice = product.variants.length
    ? Math.min(...product.variants.map((v) => v.price))
    : 0;
  const totalStock = product.variants.reduce((sum, v) => sum + v.stock_regular, 0);
  const firstAvailable = product.variants.find((v) => v.is_active && v.stock_regular > 0);
  const addingThis = firstAvailable ? busyVariantId === firstAvailable.id : false;

  return (
    <div className="group flex flex-col justify-between rounded-md border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-400">
      <div>
        <Link href={`/products/${product.slug}`} className="relative block aspect-[4/3] overflow-hidden rounded bg-neutral-100">
          <ProductCardCarousel
            images={product.images}
            fallbackSrc={product.thumbnail_url}
            alt={product.name}
            sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="transition-transform duration-500 group-hover:scale-[1.03]"
          />
        </Link>
        <div className="mt-4">
          {product.category && (
            <span className="text-[11px] font-medium text-neutral-500">
              {product.category.name}
            </span>
          )}
          <Link href={`/products/${product.slug}`}>
            <h3 className="mt-0.5 font-semibold text-neutral-950 group-hover:underline">{product.name}</h3>
          </Link>
          <p className="mt-1 line-clamp-2 text-xs text-neutral-500">{product.description}</p>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-3.5">
        <div>
          <div className="text-sm font-bold tabular-nums text-neutral-950">{formatRupiah(minPrice)}</div>
          <div className="text-[11px] text-neutral-500">Stok: {totalStock}</div>
        </div>
        <div className="flex items-center gap-2">
          <WishlistButton
            productId={product.id}
            productName={product.name}
            onError={onError}
          />
          <Link
            href={`/products/${product.slug}`}
            className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-900 hover:text-neutral-950"
          >
            Detail
          </Link>
          <button
            type="button"
            disabled={totalStock <= 0 || addingThis}
            onClick={() => onAdd(product)}
            className="inline-flex items-center justify-center gap-1.5 rounded bg-neutral-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> {addingThis ? 'Menambah...' : 'Tas'}
          </button>
        </div>
      </div>
    </div>
  );
}
