'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Package, Pencil, Plus, Search, SearchX, Trash2, TriangleAlert, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { cn, formatRupiah } from '@/lib/format';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  DashboardSkeleton,
  EmptyState,
  Input,
  PageHeader,
  Pagination,
  ProductImage,
  Toast,
} from '@/components/ui';
import type { LowStockVariant, Product } from '@/types/api';

const primaryLinkClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition-all duration-150 hover:bg-neutral-800 hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';
const secondaryLinkClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 shadow-soft transition-all duration-150 hover:border-neutral-950 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';

/**
 * Halaman baca produk (/admin/products): daftar, pencarian, stok menipis,
 * dan nonaktifkan. Membuat/mengubah produk punya halaman sendiri agar
 * daftar tetap fokus untuk memindai katalog.
 */
export function AdminProductList() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  const [products, setProducts] = useState<Product[]>([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [totalAll, setTotalAll] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [lowStockItems, setLowStockItems] = useState<LowStockVariant[]>([]);
  const [lowStockTotal, setLowStockTotal] = useState(0);
  const [lowStockThreshold, setLowStockThreshold] = useState<number | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  // Pesan sukses dari halaman tambah/edit (?created=1 / ?updated=1),
  // lalu URL dibersihkan agar refresh tidak menampilkan toast lagi.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('created')) setFeedback('Produk baru berhasil dibuat.');
    else if (params.has('updated')) setFeedback('Produk diperbarui.');
    else return;
    window.history.replaceState(null, '', '/admin/products');
  }, []);

  const requestRef = useRef(0);
  const loadProducts = useCallback(async (nextPage: number, nextPerPage: number, nextSearch: string) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), per_page: String(nextPerPage) });
      if (nextSearch) params.set('search', nextSearch);
      const res = await apiFetch<{ data: Product[] }>(`/admin/products?${params.toString()}`);
      if (requestRef.current !== requestId) return;
      const items = res.data.data || [];
      const pagination = res.meta.pagination ?? null;
      if (items.length === 0 && pagination && pagination.total > 0 && nextPage > 1) {
        setPage(nextPage - 1);
        return;
      }
      setProducts(items);
      setMeta(pagination);
      if (!nextSearch && pagination) setTotalAll(pagination.total);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar produk.');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  const loadLowStock = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: LowStockVariant[] }>('/admin/products/low-stock?per_page=100');
      const items = res.data.data || [];
      setLowStockItems(items);
      setLowStockTotal(res.meta.pagination?.total ?? items.length);
      setLowStockThreshold(
        typeof res.meta.low_stock_threshold === 'number' ? res.meta.low_stock_threshold : null,
      );
    } catch {
      setLowStockThreshold(null);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && isAdmin) void loadProducts(page, perPage, search);
  }, [isLoading, isAdmin, page, perPage, search, loadProducts]);

  useEffect(() => {
    if (!isLoading && isAdmin) void loadLowStock();
  }, [isLoading, isAdmin, loadLowStock]);

  // Debounce pencarian: ketikan baru berlaku setelah berhenti ~300ms,
  // dan selalu kembali ke halaman pertama.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const confirmDeleteProduct = async () => {
    const product = productToDelete;
    if (!product || busy) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/products/${product.id}`, { method: 'DELETE' });
      setFeedback(`Produk "${product.name}" dinonaktifkan.`);
      setProductToDelete(null);
      await Promise.all([loadProducts(page, perPage, search), loadLowStock()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menonaktifkan produk.');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin) return <DashboardSkeleton />;

  return (
    <AdminShell active="products" counts={totalAll !== null ? { products: totalAll } : undefined}>
      <PageHeader
        eyebrow="Katalog"
        title="Produk"
        description={`${totalAll ?? meta?.total ?? products.length} produk terdaftar. Kelola katalog, varian, harga, dan stok dari satu daftar.`}
      >
        <Link href="/admin/products/new" className={primaryLinkClass}>
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Tambah Produk
        </Link>
      </PageHeader>

      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />

      {lowStockThreshold !== null && lowStockTotal > 0 && (
        <Card>
          <CardHeader
            eyebrow="Inventaris"
            title="Stok Menipis"
            description={`Varian aktif dengan stok reguler ${lowStockThreshold} atau kurang, yang paling mendesak di atas.`}
            actions={<Badge tone="warning">{lowStockTotal} varian</Badge>}
          />
          <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
            {lowStockItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-neutral-600">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={2} aria-hidden="true" />
                  <span className="font-medium text-neutral-950">{item.product?.name ?? 'Produk'}</span>
                  <span className="text-neutral-300">—</span>
                  {item.name}
                  <span className="font-mono text-xs text-neutral-400">{item.sku}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-sm font-semibold tabular-nums text-amber-700">
                    Stok {item.stock_regular}
                  </span>
                  {item.product && (
                    <Link href={`/admin/products/${item.product.id}/edit`} className={secondaryLinkClass}>
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Restock
                    </Link>
                  )}
                </span>
              </div>
            ))}
            {lowStockTotal > lowStockItems.length && (
              <p className="px-5 py-3 text-xs text-neutral-500 sm:px-6">
                Menampilkan {lowStockItems.length} dari {lowStockTotal} varian menipis.
              </p>
            )}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          eyebrow="Inventaris"
          title="Daftar Produk"
          description="Cari berdasarkan nama produk, SKU varian, atau kategori."
        />
        <div className="px-5 pt-5 sm:px-6">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
              strokeWidth={2}
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama produk, SKU, atau kategori…"
              className="pl-10 pr-10"
              aria-label="Cari produk"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 transition-colors hover:text-neutral-950"
                aria-label="Bersihkan pencarian"
              >
                <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          className={cn(
            'mt-5 border-t border-neutral-100 transition-opacity duration-150',
            loading && 'pointer-events-none opacity-50',
          )}
          aria-busy={loading}
        >
          <div className="hidden grid-cols-[1fr_auto] gap-4 px-5 py-3 sm:grid sm:px-6" aria-hidden="true">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              Produk & Varian
            </span>
            <span className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              Harga • Stok
            </span>
          </div>
          <div className="divide-y divide-neutral-100">
            {products.length === 0 &&
              !loading &&
              (search ? (
                <EmptyState
                  icon={SearchX}
                  title={`Tidak ada produk yang cocok dengan "${search}"`}
                  description="Coba kata kunci lain, atau bersihkan pencarian untuk melihat semua produk."
                  action={
                    <Button size="sm" variant="secondary" onClick={() => setSearchInput('')}>
                      Bersihkan pencarian
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Package}
                  title="Belum ada produk"
                  description="Tambahkan produk pertama untuk mulai mengisi katalog toko."
                  action={
                    <Link href="/admin/products/new" className={primaryLinkClass}>
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      Tambah Produk
                    </Link>
                  }
                />
              ))}
            {products.map((product) => (
              <div key={product.id} className="px-5 py-5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                    <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-stone-50 text-neutral-300">
                      <ProductImage src={product.thumbnail_url} alt={product.name} sizes="48px" iconClassName="h-5 w-5" />
                    </span>
                    <span className="min-w-0 font-display text-[15px] font-semibold tracking-tight text-neutral-950">
                      {product.name}
                    </span>
                    {product.category && <Badge tone="neutral">{product.category.name}</Badge>}
                    {!product.is_active && <Badge tone="warning">Nonaktif</Badge>}
                    {product.images && product.images.length > 1 && (
                      <Badge tone="neutral">{product.images.length} gambar</Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Link href={`/admin/products/${product.id}/edit`} className={secondaryLinkClass}>
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Edit
                    </Link>
                    {product.is_active && (
                      <Button
                        size="sm"
                        variant="dangerSoft"
                        onClick={() => setProductToDelete(product)}
                        disabled={busy}
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Nonaktifkan
                      </Button>
                    )}
                  </div>
                </div>
                <div className="mt-3 space-y-1.5">
                  {product.variants.map((variant) => (
                    <div
                      key={variant.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-100 bg-stone-50/80 px-3.5 py-2.5 text-xs"
                    >
                      <span className="flex flex-wrap items-center gap-1.5 text-neutral-600">
                        <span className="font-mono font-medium text-neutral-800">{variant.sku}</span>
                        <span className="text-neutral-300">/</span>
                        {variant.name}
                        {!variant.is_active && <Badge tone="warning">Varian Nonaktif</Badge>}
                        {product.is_active &&
                          variant.is_active &&
                          lowStockThreshold !== null &&
                          variant.stock_regular <= lowStockThreshold && (
                            <Badge tone="warning">Stok menipis</Badge>
                          )}
                      </span>
                      <span className="font-semibold tabular-nums text-neutral-950">
                        {formatRupiah(variant.price)}
                        <span className="ml-2 font-normal text-neutral-500">
                          Stok {variant.stock_regular} • {variant.weight_gram} g
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <Pagination
          meta={meta}
          onPageChange={setPage}
          onPerPageChange={(n) => {
            setPerPage(n);
            setPage(1);
          }}
          itemLabel="produk"
          disabled={loading || busy}
        />
      </Card>

      <ConfirmModal
        open={productToDelete !== null}
        title="Nonaktifkan produk?"
        description={`Produk "${productToDelete?.name ?? ''}" akan dinonaktifkan dan tidak tampil lagi di katalog pembeli. Data produk, varian, dan riwayat pesanan tetap tersimpan, dan produk bisa diaktifkan kembali lewat Edit.`}
        confirmLabel="Nonaktifkan Produk"
        busy={busy}
        onConfirm={() => void confirmDeleteProduct()}
        onClose={() => setProductToDelete(null)}
      />
    </AdminShell>
  );
}
