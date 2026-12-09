'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, SearchX, Tags, Trash2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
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
  Toast,
} from '@/components/ui';
import type { Category } from '@/types/api';

const primaryLinkClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition-all duration-150 hover:bg-neutral-800 hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';
const secondaryLinkClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 shadow-soft transition-all duration-150 hover:border-neutral-950 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';

/**
 * Halaman baca kategori (/admin/categories): daftar dan pencarian.
 * Membuat/mengubah kategori punya halaman sendiri, sama seperti produk,
 * agar daftar tetap fokus untuk memindai katalog.
 */
export function AdminCategoryList() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  // Pesan sukses dari halaman tambah/edit (?created=1 / ?updated=1),
  // lalu URL dibersihkan agar refresh tidak menampilkan toast lagi.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('created')) setFeedback('Kategori baru berhasil dibuat.');
    else if (params.has('updated')) setFeedback('Kategori diperbarui.');
    else return;
    window.history.replaceState(null, '', '/admin/categories');
  }, []);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<Category[]>('/admin/categories');
      setCategories(res.data || []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar kategori.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && isAdmin) void loadCategories();
  }, [isLoading, isAdmin, loadCategories]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return categories;
    return categories.filter(
      (c) => c.name.toLowerCase().includes(keyword) || c.slug.toLowerCase().includes(keyword),
    );
  }, [categories, search]);

  const totalActiveProducts = useMemo(
    () => categories.reduce((sum, c) => sum + (c.products_count ?? 0), 0),
    [categories],
  );

  const confirmDeleteCategory = async () => {
    const category = categoryToDelete;
    if (!category || busy) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/categories/${category.id}`, { method: 'DELETE' });
      setFeedback(`Kategori "${category.name}" dihapus.`);
      setCategoryToDelete(null);
      await loadCategories();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus kategori.');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin) return <DashboardSkeleton />;

  return (
    <AdminShell active="categories" counts={{ categories: categories.length }}>
      <PageHeader
        eyebrow="Katalog"
        title="Kategori"
        description={`${categories.length} kategori mengelompokkan ${totalActiveProducts} produk aktif di katalog dan filter toko.`}
      >
        <Link href="/admin/categories/new" className={primaryLinkClass}>
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Tambah Kategori
        </Link>
      </PageHeader>

      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />

      <Card>
        <CardHeader
          eyebrow="Katalog"
          title="Daftar Kategori"
          description="Kategori yang masih dipakai produk aktif tidak bisa dihapus."
        />
        <div className="px-5 pt-5 sm:px-6">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
              strokeWidth={2}
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau slug kategori…"
              className="pl-10 pr-10"
              aria-label="Cari kategori"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 transition-colors hover:text-neutral-950"
                aria-label="Bersihkan pencarian"
              >
                <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          className={`mt-5 border-t border-neutral-100 transition-opacity duration-150 ${
            loading ? 'pointer-events-none opacity-50' : ''
          }`}
          aria-busy={loading}
        >
          <div
            className="hidden grid-cols-[1.4fr_1.2fr_0.6fr_auto] gap-4 px-5 py-3 sm:grid sm:px-6"
            aria-hidden="true"
          >
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              Kategori
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Slug</span>
            <span className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              Produk Aktif
            </span>
            <span className="w-44 text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
              Aksi
            </span>
          </div>
          <div className="divide-y divide-neutral-100">
            {filtered.length === 0 &&
              !loading &&
              (search.trim() ? (
                <EmptyState
                  icon={SearchX}
                  title={`Tidak ada kategori yang cocok dengan "${search.trim()}"`}
                  description="Coba kata kunci lain, atau bersihkan pencarian untuk melihat semua kategori."
                  action={
                    <Button size="sm" variant="secondary" onClick={() => setSearch('')}>
                      Bersihkan pencarian
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Tags}
                  title="Belum ada kategori"
                  description="Buat kategori pertama agar produk bisa dikelompokkan di katalog."
                  action={
                    <Link href="/admin/categories/new" className={primaryLinkClass}>
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      Tambah Kategori
                    </Link>
                  }
                />
              ))}
            {filtered.map((c) => {
              const inUse = (c.products_count ?? 0) > 0;
              return (
                <div
                  key={c.id}
                  className="grid items-center gap-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:grid-cols-[1.4fr_1.2fr_0.6fr_auto] sm:gap-4 sm:px-6"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300">
                      {c.name.slice(0, 2)}
                    </span>
                    <div className="truncate font-semibold text-neutral-950">{c.name}</div>
                  </div>
                  <div className="truncate font-mono text-xs text-neutral-500">{c.slug}</div>
                  <div className="flex items-center gap-2 sm:justify-end">
                    <span className="text-sm font-semibold tabular-nums text-neutral-950">
                      {c.products_count ?? 0}
                    </span>
                    {inUse && <Badge tone="neutral">Dipakai</Badge>}
                  </div>
                  <div className="flex gap-2 sm:w-44 sm:justify-end">
                    <Link href={`/admin/categories/${c.id}/edit`} className={secondaryLinkClass}>
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Edit
                    </Link>
                    <Button
                      size="sm"
                      variant="dangerSoft"
                      onClick={() => setCategoryToDelete(c)}
                      disabled={busy || inUse}
                      title={
                        inUse
                          ? 'Masih dipakai produk aktif, pindahkan atau nonaktifkan produknya dulu'
                          : undefined
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Hapus
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {search.trim() && filtered.length > 0 && (
          <p className="border-t border-neutral-100 px-5 py-3 text-xs text-neutral-500 sm:px-6">
            Menampilkan {filtered.length} dari {categories.length} kategori.
          </p>
        )}
      </Card>

      <ConfirmModal
        open={categoryToDelete !== null}
        title="Hapus kategori?"
        description={`Kategori "${categoryToDelete?.name ?? ''}" akan dihapus permanen. Bila masih dipakai produk aktif, penghapusan akan ditolak — pindahkan atau nonaktifkan produknya terlebih dahulu.`}
        confirmLabel="Hapus Kategori"
        busy={busy}
        onConfirm={() => void confirmDeleteCategory()}
        onClose={() => setCategoryToDelete(null)}
      />
    </AdminShell>
  );
}
