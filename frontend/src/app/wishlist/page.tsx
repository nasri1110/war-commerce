'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { fetchWishlist, useWishlist } from '@/lib/wishlist';
import { Button, Card, EmptyState, PageHeader, Pagination, SkeletonBlock } from '@/components/ui';
import type { WishlistItem } from '@/types/api';

export default function WishlistPage() {
  const { user, isLoading, refreshCart } = useAuth();
  const { remove } = useWishlist();
  const router = useRouter();
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyVariantId, setBusyVariantId] = useState<number | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);

  // Nomor urut permintaan: respons lama tidak boleh menimpa yang baru.
  const requestRef = useRef(0);

  const loadWishlist = useCallback(async (targetPage: number, targetPerPage: number) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const { items: latest, meta: latestMeta } = await fetchWishlist(targetPage, targetPerPage);
      if (requestRef.current !== requestId) return;

      // Halaman bisa menjadi kosong setelah penghapusan; mundur satu halaman.
      if (latest.length === 0 && latestMeta && latestMeta.total > 0 && targetPage > 1) {
        setPage(targetPage - 1);
        return;
      }

      setItems(latest);
      setMeta(latestMeta);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat wishlist.');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadWishlist(page, perPage);
  }, [user, isLoading, router, loadWishlist, page, perPage]);

  const handleAddToCart = async (item: WishlistItem) => {
    const firstAvailable = item.product.variants.find((v) => v.is_active && v.stock_regular > 0);
    if (!firstAvailable || busyVariantId !== null) return;

    setBusyVariantId(firstAvailable.id);
    setFeedback(null);
    setError(null);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ product_variant_id: firstAvailable.id, qty: 1 }),
      });
      await refreshCart();
      setFeedback(`${item.product.name} (${firstAvailable.name}) ditambahkan ke tas belanja.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menambahkan ke tas belanja.');
    } finally {
      setBusyVariantId(null);
    }
  };

  const handleRemove = async (item: WishlistItem) => {
    if (removingId !== null) return;
    setRemovingId(item.product_id);
    setError(null);
    try {
      await remove(item.product_id);
      setItems((prev) => prev.filter((entry) => entry.product_id !== item.product_id));
      setMeta((prev) => (prev ? { ...prev, total: Math.max(0, prev.total - 1) } : prev));
      // Bila halaman ini habis, muat ulang agar paginasi tetap akurat.
      if (items.length <= 1 && page > 1) {
        setPage(page - 1);
      } else if (items.length <= 1) {
        loadWishlist(page, perPage);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus dari wishlist.');
    } finally {
      setRemovingId(null);
    }
  };

  if (isLoading) {
    return <SkeletonBlock className="h-44" />;
  }

  if (!user) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Akun"
        title="Wishlist"
        description={
          meta && meta.total > 0
            ? `${meta.total} produk tersimpan. Tambahkan ke tas kapan pun kamu siap.`
            : 'Produk yang kamu simpan akan muncul di sini.'
        }
      />

      {feedback && (
        <div className="rounded-md border border-neutral-300 bg-white px-4 py-3 text-sm text-neutral-900">{feedback}</div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <Card>
        {loading ? (
          <div className="space-y-3 p-5 sm:p-6">
            {[1, 2, 3].map((i) => (
              <SkeletonBlock key={i} className="h-24" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Wishlist kamu masih kosong"
            description="Ketuk ikon hati pada produk di katalog untuk menyimpannya di sini."
            action={
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
              >
                Lihat Katalog
              </Link>
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-neutral-100">
              {items.map((item) => {
                const product = item.product;
                const firstAvailable = product.variants.find((v) => v.is_active && v.stock_regular > 0);
                const canBuy = product.is_active && firstAvailable !== undefined;
                const addingThis = firstAvailable ? busyVariantId === firstAvailable.id : false;

                return (
                  <li key={item.id} className="flex gap-4 px-5 py-4 sm:px-6">
                    <Link
                      href={`/products/${product.slug}`}
                      className="relative h-20 w-20 shrink-0 overflow-hidden rounded bg-neutral-100"
                    >
                      {product.thumbnail_url && (
                        <Image
                          src={product.thumbnail_url}
                          alt={product.name}
                          fill
                          sizes="80px"
                          className="object-cover"
                        />
                      )}
                    </Link>

                    <div className="min-w-0 flex-1">
                      {product.category && (
                        <span className="text-[10px] font-medium text-neutral-500">{product.category.name}</span>
                      )}
                      <Link href={`/products/${product.slug}`}>
                        <h3 className="truncate font-semibold text-neutral-950 hover:underline">{product.name}</h3>
                      </Link>
                      {!product.is_active ? (
                        <p className="mt-1 text-xs font-semibold text-red-700">Produk tidak lagi tersedia</p>
                      ) : (
                        <p className="mt-1 text-xs text-neutral-500">
                          Stok: {product.total_stock}
                          {firstAvailable ? ` • Varian ${firstAvailable.name}` : ' • Stok habis'}
                        </p>
                      )}
                      {product.min_price !== null && (
                        <div className="mt-1.5 text-sm font-bold tabular-nums text-neutral-950">
                          {formatRupiah(product.min_price)}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link
                          href={`/products/${product.slug}`}
                          className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-900 hover:text-neutral-950"
                        >
                          Detail
                        </Link>
                        <button
                          type="button"
                          disabled={!canBuy || addingThis}
                          onClick={() => handleAddToCart(item)}
                          className="inline-flex items-center justify-center gap-1.5 rounded bg-neutral-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" /> {addingThis ? 'Menambah...' : 'Tas'}
                        </button>
                        <button
                          type="button"
                          disabled={removingId === item.product_id}
                          onClick={() => handleRemove(item)}
                          className="inline-flex items-center justify-center gap-1.5 rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:border-red-400 disabled:opacity-40"
                          aria-label={`Hapus ${product.name} dari wishlist`}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Hapus
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination
              meta={meta}
              onPageChange={setPage}
              onPerPageChange={(value) => {
                setPerPage(value);
                setPage(1);
              }}
              perPageOptions={[10, 15, 25, 50]}
              itemLabel="produk"
              disabled={loading}
            />
          </>
        )}
      </Card>

      {error && items.length === 0 && !loading && (
        <div className="text-center">
          <Button variant="secondary" onClick={() => loadWishlist(page, perPage)}>
            Coba Lagi
          </Button>
        </div>
      )}
    </div>
  );
}
