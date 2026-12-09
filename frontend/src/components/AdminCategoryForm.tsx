'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Pencil, Plus, Tags, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { slugifyCategoryName } from '@/lib/productForm';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  DashboardSkeleton,
  Field,
  Input,
  PageHeader,
  Toast,
} from '@/components/ui';
import type { Category } from '@/types/api';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Halaman tambah/edit kategori (/admin/categories/new dan
 * /admin/categories/[id]/edit), terpisah dari daftar seperti produk:
 * form fokus satu tugas, ringkasan pratinjau di samping, dan perubahan
 * belum tersimpan tidak hilang diam-diam.
 */
export function AdminCategoryForm({ categoryId }: { categoryId?: number }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const isEditing = categoryId !== undefined;

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // Slug baru dianggap manual setelah admin mengetiknya sendiri; sebelum
  // itu slug mengikuti nama secara otomatis (mode tambah).
  const [slugTouched, setSlugTouched] = useState(isEditing);
  const [productsCount, setProductsCount] = useState<number | null>(null);
  const [loadingCategory, setLoadingCategory] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const initialSnapshotRef = useRef(JSON.stringify({ name: '', slug: '', slugTouched: isEditing }));

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  useEffect(() => {
    if (isLoading || !isAdmin || !isEditing) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<Category>(`/admin/categories/${categoryId}`);
        if (cancelled) return;
        const category = res.data;
        setName(category.name);
        setSlug(category.slug);
        setSlugTouched(true);
        setProductsCount(category.products_count ?? 0);
        initialSnapshotRef.current = JSON.stringify({
          name: category.name,
          slug: category.slug,
          slugTouched: true,
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError ? err.message : 'Gagal memuat kategori yang akan diubah.',
        );
      } finally {
        if (!cancelled) setLoadingCategory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, isAdmin, isEditing, categoryId]);

  const effectiveSlug = slugTouched ? slug.trim() : slugifyCategoryName(name);
  const slugChanged = isEditing && effectiveSlug !== JSON.parse(initialSnapshotRef.current).slug;

  const isDirty = useMemo(
    () => JSON.stringify({ name, slug, slugTouched }) !== initialSnapshotRef.current,
    [name, slug, slugTouched],
  );

  // Cegah perubahan belum tersimpan hilang karena tab ditutup/refresh.
  useEffect(() => {
    if (!isDirty || busy) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty, busy]);

  const goBackToList = useCallback(() => {
    if (isDirty && !busy) {
      setConfirmDiscard(true);
      return;
    }
    router.push('/admin/categories');
  }, [isDirty, busy, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Nama kategori wajib diisi.');
      return;
    }
    if (isEditing && !effectiveSlug) {
      setError('Slug tidak boleh kosong saat mengedit kategori.');
      return;
    }
    if (slugTouched && effectiveSlug && !SLUG_PATTERN.test(effectiveSlug)) {
      setError('Slug hanya boleh huruf kecil, angka, dan tanda hubung (mis. sepatu-lari).');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const payload: { name: string; slug?: string } = { name: trimmedName };
      // Slug hanya dikirim bila memang diubah/diisi manual: mengganti
      // nama tidak boleh diam-diam mengubah slug URL katalog.
      if (slugTouched && effectiveSlug && (!isEditing || slugChanged)) {
        payload.slug = effectiveSlug;
      }
      if (isEditing) {
        await apiFetch(`/admin/categories/${categoryId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        router.push('/admin/categories?updated=1');
      } else {
        await apiFetch('/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        router.push('/admin/categories?created=1');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan kategori.');
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin || loadingCategory) return <DashboardSkeleton />;

  const actionButtons = (
    <>
      <Button variant="secondary" onClick={goBackToList} disabled={busy}>
        Batal
      </Button>
      <Button type="submit" disabled={busy || loadError !== null}>
        {isEditing ? (
          <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        )}
        {busy ? 'Menyimpan...' : isEditing ? 'Simpan Perubahan' : 'Simpan Kategori'}
      </Button>
    </>
  );

  return (
    <AdminShell active="categories">
      <div>
        <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-neutral-500">
          <Link href="/admin/categories" className="font-medium transition-colors hover:text-neutral-950">
            Kategori
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-neutral-300" strokeWidth={2} aria-hidden="true" />
          <span aria-current="page" className="font-semibold text-neutral-950">
            {isEditing ? 'Edit Kategori' : 'Tambah Kategori'}
          </span>
        </nav>
        <PageHeader
          eyebrow="Katalog"
          title={isEditing ? 'Edit Kategori' : 'Tambah Kategori Baru'}
          description={
            isEditing
              ? 'Perbarui nama atau slug kategori ini.'
              : 'Kategori mengelompokkan produk di katalog dan filter toko.'
          }
        >
          <Button variant="secondary" onClick={goBackToList} disabled={busy}>
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Kembali ke Daftar
          </Button>
        </PageHeader>
      </div>

      <Toast feedback={null} error={error} onCloseFeedback={() => {}} onCloseError={() => setError(null)} />

      {loadError ? (
        <Card>
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-50 ring-1 ring-red-100">
              <TriangleAlert className="h-6 w-6 text-red-600" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="mt-4 font-display text-sm font-semibold text-neutral-900">Data tidak dapat dimuat</p>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">{loadError}</p>
            <Link
              href="/admin/categories"
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 shadow-soft transition-colors hover:border-neutral-950"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Kembali ke Daftar Kategori
            </Link>
          </div>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <Card>
            <CardHeader
              eyebrow="Katalog"
              title="Informasi Kategori"
              description="Nama yang dilihat pembeli dan slug untuk URL katalog."
            />
            <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Nama Kategori *" htmlFor="category-name">
                <Input
                  id="category-name"
                  required
                  autoFocus={!isEditing}
                  maxLength={100}
                  placeholder="Mis. Sepatu Lari"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field
                label={isEditing ? 'Slug *' : 'Slug (opsional)'}
                htmlFor="category-slug"
                hint={
                  slugTouched
                    ? 'Slug dipakai di URL katalog. Huruf kecil, angka, dan tanda hubung.'
                    : `Kosongkan untuk dibuat otomatis dari nama${name.trim() ? `: "${slugifyCategoryName(name)}"` : ''}.`
                }
              >
                <Input
                  id="category-slug"
                  maxLength={120}
                  placeholder={slugifyCategoryName(name) || 'sepatu-lari'}
                  value={slugTouched ? slug : slugifyCategoryName(name)}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                />
              </Field>
              {slugChanged && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-800">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                  Slug berubah dari URL katalog lama. Tautan kategori yang sudah tersebar dengan slug lama
                  tidak akan mengarah ke kategori ini lagi.
                </p>
              )}
              <div className="hidden flex-wrap justify-end gap-2 pt-2 xl:flex">{actionButtons}</div>
            </div>
          </Card>

          <Card className="xl:sticky xl:top-24">
            <CardHeader eyebrow="Ringkasan" title="Pratinjau Kategori" />
            <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300">
                  {name.trim() ? name.trim().slice(0, 2) : <Tags className="h-5 w-5" strokeWidth={2} aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-semibold text-neutral-950">
                    {name.trim() || 'Nama kategori'}
                  </div>
                  <div className="truncate font-mono text-xs text-neutral-500">
                    {effectiveSlug || 'slug-kategori'}
                  </div>
                </div>
              </div>
              <dl className="space-y-2.5 border-t border-neutral-100 pt-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Slug</dt>
                  <dd>
                    <Badge tone={slugTouched ? 'neutral' : 'success'}>
                      {slugTouched ? 'Manual' : 'Otomatis dari nama'}
                    </Badge>
                  </dd>
                </div>
                {isEditing && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500">Produk aktif</dt>
                    <dd className="font-semibold tabular-nums text-neutral-950">{productsCount ?? 0}</dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Status</dt>
                  <dd className="font-medium text-neutral-950">
                    {isDirty ? 'Ada perubahan belum disimpan' : 'Belum ada perubahan'}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>

          <div className="sticky bottom-3 z-10 flex flex-wrap justify-end gap-2 rounded-2xl border border-neutral-200 bg-white/95 p-3 shadow-premium backdrop-blur xl:hidden">
            {actionButtons}
          </div>
        </form>
      )}

      <ConfirmModal
        open={confirmDiscard}
        title="Buang perubahan?"
        description="Perubahan kategori yang belum disimpan akan hilang."
        confirmLabel="Buang Perubahan"
        onConfirm={() => router.push('/admin/categories')}
        onClose={() => setConfirmDiscard(false)}
      />
    </AdminShell>
  );
}
