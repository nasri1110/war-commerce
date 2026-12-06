'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Search, SearchX } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { ProductCard } from '@/components/ProductCard';
import { Button, EmptyState, Input, PageHeader, Pagination, Select } from '@/components/ui';
import type { Category, Product } from '@/types/api';

type SortOption = 'newest' | 'price_asc' | 'price_desc';

const PER_PAGE = 12;
const SEARCH_DEBOUNCE_MS = 400;

export default function ProdukPage() {
  const { user, refreshCart } = useAuth();
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyVariantId, setBusyVariantId] = useState<number | null>(null);

  // Nomor urut permintaan: respons lama tidak boleh menimpa yang baru.
  const requestRef = useRef(0);

  // Debounce pencarian: ketikan cepat tidak menembak API per huruf.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<Category[]>('/categories');
        if (!cancelled) setCategories(res.data);
      } catch {
        // Dropdown kategori bersifat pelengkap; katalog tetap jalan tanpanya.
        if (!cancelled) setCategories([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadProducts = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        per_page: String(PER_PAGE),
        page: String(page),
        sort,
      });
      if (search) params.set('q', search);
      if (category) params.set('category', category);

      const res = await apiFetch<{ data: Product[] }>(`/products?${params.toString()}`);
      if (requestRef.current !== requestId) return;
      setProducts(res.data.data || []);
      setMeta(res.meta.pagination ?? null);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat katalog.');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, [page, search, category, sort]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleAddRegular = async (product: Product) => {
    if (!user) {
      router.push('/login');
      return;
    }

    const firstVariant = product.variants.find((v) => v.is_active && v.stock_regular > 0);
    if (!firstVariant) {
      setFeedback({ type: 'err', text: 'Stok produk sedang habis.' });
      return;
    }

    setBusyVariantId(firstVariant.id);
    setFeedback(null);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ product_variant_id: firstVariant.id, qty: 1 }),
      });
      await refreshCart();
      setFeedback({ type: 'ok', text: `${product.name} (${firstVariant.name}) ditambahkan ke tas belanja.` });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menambahkan ke tas belanja.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyVariantId(null);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setCategory('');
    setSort('newest');
    setPage(1);
  };

  const hasActiveFilters = search !== '' || category !== '' || sort !== 'newest';
  const showSkeleton = loading && products.length === 0;
  const showEmpty = !loading && !error && products.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Katalog"
        title="Semua Produk"
        description={
          meta
            ? `${meta.total} produk tersedia. Cari, saring per kategori, dan urutkan sesuai kebutuhanmu.`
            : 'Cari, saring per kategori, dan urutkan produk sesuai kebutuhanmu.'
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-md border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-neutral-300 bg-white text-neutral-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-medium underline">
            Tutup
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <label htmlFor="katalog-search" className="sr-only">
            Cari produk
          </label>
          <Input
            id="katalog-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari nama produk, SKU, atau kategori…"
            className="pl-10"
          />
        </div>

        <div className="flex gap-3">
          <div className="flex-1 sm:flex-none">
            <label htmlFor="katalog-kategori" className="sr-only">
              Filter kategori
            </label>
            <Select
              id="katalog-kategori"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="sm:w-52"
            >
              <option value="">Semua Kategori</option>
              {categories.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.name}
                  {typeof item.products_count === 'number' ? ` (${item.products_count})` : ''}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex-1 sm:flex-none">
            <label htmlFor="katalog-urutan" className="sr-only">
              Urutkan produk
            </label>
            <Select
              id="katalog-urutan"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as SortOption);
                setPage(1);
              }}
              className="sm:w-44"
            >
              <option value="newest">Terbaru</option>
              <option value="price_asc">Termurah</option>
              <option value="price_desc">Termahal</option>
            </Select>
          </div>
        </div>
      </div>

      {hasActiveFilters && !showEmpty && (
        <div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 underline-offset-4 transition-colors hover:text-neutral-950 hover:underline"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset filter
          </button>
        </div>
      )}

      {showSkeleton && (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-80 animate-pulse rounded-md bg-neutral-200/70" />
          ))}
        </div>
      )}

      {error && products.length === 0 && !loading && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-8 text-center">
          <p className="text-sm text-red-800">{error}</p>
          <div className="mt-4">
            <Button variant="secondary" onClick={loadProducts}>
              Coba Lagi
            </Button>
          </div>
        </div>
      )}

      {showEmpty && (
        <div className="rounded-md border border-neutral-200 bg-white">
          <EmptyState
            icon={SearchX}
            title="Tidak ada produk yang cocok"
            description="Coba ubah kata kunci, pilih kategori lain, atau reset filter untuk melihat semua produk."
            action={
              <Button variant="secondary" onClick={resetFilters}>
                <RotateCcw className="h-4 w-4" /> Reset Filter
              </Button>
            }
          />
        </div>
      )}

      {products.length > 0 && (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                busyVariantId={busyVariantId}
                onAdd={handleAddRegular}
                onError={(text) => setFeedback({ type: 'err', text })}
              />
            ))}
          </div>

          <Pagination
            meta={meta}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            itemLabel="produk"
            disabled={loading}
            className="rounded-md border border-neutral-200 bg-white"
          />
        </>
      )}
    </div>
  );
}
