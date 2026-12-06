'use client';

import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShoppingBag } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { WishlistButton } from '@/components/WishlistButton';
import { ReviewList } from '@/components/ReviewList';
import { StarRating } from '@/components/StarRating';
import { ProductImage } from '@/components/ui/ProductImage';
import type { Product } from '@/types/api';

export default function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { user, refreshCart } = useAuth();
  const router = useRouter();

  const [product, setProduct] = useState<Product | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Product>(`/products/${slug}`)
      .then((res) => {
        if (cancelled) return;
        setProduct(res.data);
        if (res.data.variants.length > 0) {
          setSelectedVariantId(res.data.variants[0].id);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setMessage(err instanceof ApiError ? err.message : 'Produk tidak ditemukan.');
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!product) {
    return <div className="rounded-md border border-neutral-200 bg-white p-6 text-sm text-neutral-500">{message || 'Memuat produk...'}</div>;
  }

  const activeVariant = product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];

  // Galeri: pakai daftar gambar bila ada, jatuh ke thumbnail tunggal untuk produk lama.
  const galleryImages =
    product.images && product.images.length > 0
      ? product.images.map((img) => img.url)
      : product.thumbnail_url
        ? [product.thumbnail_url]
        : [];
  const activeImage = galleryImages[Math.min(selectedImageIdx, Math.max(galleryImages.length - 1, 0))];

  const handleAddToCart = async () => {
    if (!user) {
      router.push('/login');
      return;
    }
    if (!activeVariant || adding) return;

    setAdding(true);
    setMessage(null);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ product_variant_id: activeVariant.id, qty }),
      });
      await refreshCart();
      setMessage('Ditambahkan ke tas belanja.');
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Gagal menambahkan item.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-6">
    <div className="grid gap-10 rounded-md border border-neutral-200 bg-white p-6 md:grid-cols-2 md:p-8">
      <div>
        <div className="relative aspect-square overflow-hidden rounded bg-neutral-100">
          <ProductImage src={activeImage} alt={product.name} sizes="(max-width: 768px) 100vw, 50vw" priority iconClassName="h-12 w-12" />
        </div>
        {galleryImages.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {galleryImages.map((url, idx) => (
              <button
                key={`${url}-${idx}`}
                type="button"
                aria-label={`Lihat gambar ${idx + 1}`}
                onClick={() => setSelectedImageIdx(idx)}
                className={`relative h-16 w-16 overflow-hidden rounded border transition-colors ${
                  idx === selectedImageIdx ? 'border-neutral-950' : 'border-neutral-200 hover:border-neutral-400'
                }`}
              >
                <ProductImage src={url} alt={`${product.name} ${idx + 1}`} sizes="64px" iconClassName="h-5 w-5" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col justify-between space-y-6">
        <div>
          {product.category && (
            <span className="text-[11px] font-medium text-neutral-500">
              {product.category.name}
            </span>
          )}
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-neutral-950">{product.name}</h1>
          {product.review_summary && product.review_summary.count > 0 && (
            <div className="mt-2 flex items-center gap-2 text-sm text-neutral-600">
              <StarRating value={product.review_summary.average ?? 0} size="sm" />
              <span className="font-semibold tabular-nums text-neutral-950">
                {(product.review_summary.average ?? 0).toFixed(1).replace('.', ',')}
              </span>
              <span>({product.review_summary.count} ulasan)</span>
            </div>
          )}
          <p className="mt-3 text-sm leading-relaxed text-neutral-600">{product.description}</p>

          {activeVariant && (
            <div className="mt-5 font-display text-3xl font-bold tabular-nums text-neutral-950">{formatRupiah(activeVariant.price)}</div>
          )}

          <div className="mt-6 space-y-2.5">
            <label className="block text-xs font-medium text-neutral-500">Varian</label>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((variant) => (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => {
                    setSelectedVariantId(variant.id);
                    // Jumlah dari varian sebelumnya bisa melebihi stok varian ini.
                    setQty((q) => Math.min(q, Math.max(1, variant.stock_regular)));
                  }}
                  className={`rounded border px-3.5 py-2 text-xs font-medium transition-colors ${
                    variant.id === activeVariant?.id
                      ? 'border-neutral-950 bg-neutral-950 text-white'
                      : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-900'
                  }`}
                >
                  {variant.name} (Stok: {variant.stock_regular})
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <label htmlFor="qty-input" className="text-xs font-medium text-neutral-600">Jumlah</label>
            <input
              id="qty-input"
              type="number"
              min={1}
              max={activeVariant?.stock_regular || 1}
              value={qty}
              onChange={(e) => setQty(Math.min(activeVariant?.stock_regular || 1, Math.max(1, Number(e.target.value) || 1)))}
              className="w-20 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950 shadow-soft transition-colors hover:border-neutral-400 focus:border-neutral-950 focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06]"
            />
          </div>
        </div>

        <div className="space-y-3">
          {message && (
            <div className="rounded border border-neutral-300 bg-stone-50 px-3 py-2 text-xs text-neutral-800">{message}</div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!activeVariant || activeVariant.stock_regular <= 0 || adding}
              onClick={handleAddToCart}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded bg-neutral-950 py-3.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-40"
            >
              <ShoppingBag className="h-4 w-4" /> {adding ? 'Menambahkan...' : 'Tambahkan ke Tas Belanja'}
            </button>
            <WishlistButton productId={product.id} productName={product.name} showLabel onError={setMessage} />
          </div>
        </div>
      </div>
    </div>
    <ReviewList slug={slug} summary={product.review_summary} />
    </div>
  );
}
