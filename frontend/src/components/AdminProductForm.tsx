'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ImagePlus,
  Package,
  Pencil,
  Plus,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import {
  buildProductPayload,
  emptyProductForm,
  emptyVariant,
  validateImageFile,
  validateProductForm,
  type ProductFormState,
  type VariantForm,
} from '@/lib/productForm';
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
  Select,
  Switch,
  Textarea,
  Toast,
} from '@/components/ui';
import type { Category, Product } from '@/types/api';

interface AdminProductFormProps {
  /** Ada = mode edit produk tersebut; kosong = tambah produk baru. */
  productId?: number;
}

function productToForm(product: Product): ProductFormState {
  return {
    name: product.name,
    description: product.description ?? '',
    category_id: product.category_id ?? product.category?.id ?? null,
    images:
      product.images && product.images.length > 0
        ? product.images.map((img) => img.url)
        : product.thumbnail_url
          ? [product.thumbnail_url]
          : [],
    is_active: product.is_active,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      name: variant.name,
      price: variant.price,
      weight_gram: variant.weight_gram,
      stock_regular: variant.stock_regular,
      is_active: variant.is_active,
    })),
  };
}

/**
 * Halaman tulis produk: /admin/products/new (tambah) dan
 * /admin/products/[id]/edit (ubah). Form dibagi per seksi dengan panel
 * ringkasan + aksi yang selalu terlihat, terpisah dari daftar produk.
 */
export function AdminProductForm({ productId }: AdminProductFormProps) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const isEditing = productId !== undefined;
  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  const [form, setForm] = useState<ProductFormState>(emptyProductForm);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingProduct, setLoadingProduct] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const initialSnapshotRef = useRef<string>(JSON.stringify(emptyProductForm()));

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  useEffect(() => {
    if (isLoading || !isAdmin) return undefined;
    let cancelled = false;

    void (async () => {
      try {
        const [categoryRes, productRes] = await Promise.all([
          apiFetch<Category[]>('/admin/categories'),
          isEditing ? apiFetch<Product>(`/admin/products/${productId}`) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setCategories(categoryRes.data || []);
        if (productRes) {
          const nextForm = productToForm(productRes.data);
          setForm(nextForm);
          initialSnapshotRef.current = JSON.stringify(nextForm);
        }
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError
            ? err.message
            : isEditing
              ? 'Gagal memuat produk yang akan diubah.'
              : 'Gagal memuat kategori produk.',
        );
      } finally {
        if (!cancelled) setLoadingProduct(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoading, isAdmin, isEditing, productId]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== initialSnapshotRef.current,
    [form],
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
    router.push('/admin/products');
  }, [isDirty, busy, router]);

  const handleImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingImage(true);
    const failures: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const fileError = validateImageFile(file);
        if (fileError) {
          failures.push(fileError);
          continue;
        }
        try {
          const formData = new FormData();
          formData.append('image', file);
          const res = await apiFetch<{ url: string }>('/admin/products/upload-image', {
            method: 'POST',
            body: formData,
          });
          setForm((prev) => ({ ...prev, images: [...prev.images, res.data.url] }));
        } catch (err) {
          failures.push(`"${file.name}": ${err instanceof ApiError ? err.message : 'gagal diunggah.'}`);
        }
      }
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
    if (failures.length > 0) {
      setError(
        failures.length === 1
          ? failures[0]
          : `${failures.length} gambar gagal diunggah: ${failures.join(' ')}`,
      );
    }
  };

  const handleAddImageUrl = () => {
    const url = imageUrlInput.trim();
    if (!url) return;
    setForm((prev) => ({ ...prev, images: [...prev.images, url] }));
    setImageUrlInput('');
  };

  const makePrimaryImage = (index: number) =>
    setForm((prev) => ({
      ...prev,
      images: [prev.images[index], ...prev.images.filter((_, i) => i !== index)],
    }));

  const updateVariant = (index: number, patch: Partial<VariantForm>) =>
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((variant, i) => (i === index ? { ...variant, ...patch } : variant)),
    }));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || uploadingImage) return;
    const validationError = validateProductForm(form, isEditing);
    if (validationError) {
      setError(validationError);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = buildProductPayload(form, isEditing);
      if (isEditing) {
        await apiFetch(`/admin/products/${productId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      // Tandai bersih agar guard perubahan tidak menahan navigasi sukses.
      initialSnapshotRef.current = JSON.stringify(form);
      router.push(isEditing ? '/admin/products?updated=1' : '/admin/products?created=1');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin || loadingProduct) return <DashboardSkeleton />;

  const selectedCategory = categories.find((category) => category.id === form.category_id);
  const totalStock = form.variants.reduce(
    (sum, variant) => sum + (Number.isFinite(variant.stock_regular) ? variant.stock_regular : 0),
    0,
  );
  const lowestPrice = form.variants.reduce<number | null>(
    (lowest, variant) =>
      Number.isFinite(variant.price) && variant.price > 0
        ? lowest === null
          ? variant.price
          : Math.min(lowest, variant.price)
        : lowest,
    null,
  );

  const actionButtons = (
    <>
      <Button variant="secondary" onClick={goBackToList} disabled={busy}>
        Batal
      </Button>
      <Button type="submit" disabled={busy || uploadingImage || loadError !== null}>
        {isEditing ? (
          <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        )}
        {busy ? 'Menyimpan...' : isEditing ? 'Simpan Perubahan' : 'Simpan Produk'}
      </Button>
    </>
  );

  return (
    <AdminShell active="products">
      <div>
        <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-neutral-500">
          <Link href="/admin/products" className="font-medium transition-colors hover:text-neutral-950">
            Produk
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-neutral-300" strokeWidth={2} aria-hidden="true" />
          <span aria-current="page" className="font-semibold text-neutral-950">
            {isEditing ? 'Edit Produk' : 'Tambah Produk'}
          </span>
        </nav>
        <PageHeader
          eyebrow="Katalog"
          title={isEditing ? 'Edit Produk' : 'Tambah Produk Baru'}
          description={
            isEditing
              ? 'Perbarui detail, gambar, varian, harga, dan stok produk ini.'
              : 'Isi detail produk, unggah gambar, lalu atur varian beserta harga dan stoknya.'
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
              href="/admin/products"
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 shadow-soft transition-colors hover:border-neutral-950"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Kembali ke Daftar Produk
            </Link>
          </div>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader
                eyebrow="Langkah 1"
                title="Informasi Produk"
                description="Nama dan deskripsi yang dilihat pembeli di katalog."
              />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                <Field label="Nama Produk *" htmlFor="product-name">
                  <Input
                    id="product-name"
                    required
                    autoFocus={!isEditing}
                    maxLength={200}
                    placeholder="Mis. Hoodie Oversize Washed Black"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </Field>
                <Field label="Kategori *" htmlFor="product-category">
                  <Select
                    id="product-category"
                    required={!isEditing}
                    aria-label="Kategori produk"
                    value={form.category_id ?? ''}
                    onChange={(e) =>
                      setForm({ ...form, category_id: e.target.value ? Number(e.target.value) : null })
                    }
                  >
                    <option value="">Pilih Kategori</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Deskripsi *"
                  htmlFor="product-description"
                  hint="Minimal 10 karakter. Sebutkan bahan, potongan, dan detail penting lainnya."
                >
                  <Textarea
                    id="product-description"
                    required
                    placeholder="Bahan, potongan, dan detail produk..."
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    rows={5}
                  />
                </Field>
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Langkah 2"
                title="Gambar Produk"
                description="Gambar pertama menjadi gambar utama di kartu katalog."
              />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  aria-label="Pilih gambar produk"
                  onChange={(e) => void handleImageFiles(e.target.files)}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="secondary"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={uploadingImage || busy}
                  >
                    <ImagePlus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    {uploadingImage ? 'Mengunggah...' : 'Upload Gambar'}
                  </Button>
                  <span className="text-xs text-neutral-500">JPG/PNG/WebP, maks 2 MB per gambar.</span>
                </div>

                {form.images.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {form.images.map((url, index) => (
                      <div
                        key={`${url}-${index}`}
                        className="group relative aspect-square overflow-hidden rounded-2xl border border-neutral-200 bg-stone-50"
                      >
                        <Image
                          src={url}
                          alt={`Gambar produk ${index + 1}`}
                          fill
                          sizes="(max-width: 640px) 50vw, 220px"
                          className="object-cover"
                        />
                        {index === 0 ? (
                          <span className="absolute left-2 top-2 rounded-full bg-neutral-950/85 px-2 py-0.5 text-[10px] font-semibold text-white">
                            Utama
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => makePrimaryImage(index)}
                            className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-neutral-950/85 px-2 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          >
                            <Star className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                            Jadikan utama
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Hapus gambar ${index + 1}`}
                          onClick={() =>
                            setForm((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== index) }))
                          }
                          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-neutral-950/85 text-white transition-colors hover:bg-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center rounded-2xl border border-dashed border-neutral-300 bg-stone-50/70 px-6 py-10 text-center">
                    <Package className="h-6 w-6 text-neutral-400" strokeWidth={1.75} aria-hidden="true" />
                    <p className="mt-3 text-sm font-semibold text-neutral-900">Belum ada gambar</p>
                    <p className="mt-1 max-w-sm text-xs text-neutral-500">
                      Upload minimal satu gambar agar produk tampil menarik di katalog.
                    </p>
                  </div>
                )}

                <Field label="Atau tempel URL gambar" htmlFor="product-image-url">
                  <div className="flex gap-2">
                    <Input
                      id="product-image-url"
                      type="url"
                      placeholder="https://..."
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      className="min-w-0 flex-1"
                    />
                    <Button variant="secondary" onClick={handleAddImageUrl} disabled={!imageUrlInput.trim()}>
                      Tambah URL
                    </Button>
                  </div>
                </Field>
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Langkah 3"
                title="Varian, Harga & Stok"
                description="Setiap varian punya SKU, harga, berat, dan stoknya sendiri."
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setForm({ ...form, variants: [...form.variants, emptyVariant()] })}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Tambah Varian
                  </Button>
                }
              />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                {form.variants.map((variant, index) => (
                  <div
                    key={variant.id ?? `new-${index}`}
                    className="space-y-4 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-900">
                        Varian {index + 1}
                        {variant.id && <span className="ml-1.5 text-xs font-normal text-neutral-400">(tersimpan)</span>}
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="flex min-h-9 cursor-pointer items-center gap-1.5 text-xs font-medium text-neutral-600">
                          <input
                            type="checkbox"
                            checked={variant.is_active}
                            onChange={(e) => updateVariant(index, { is_active: e.target.checked })}
                            className="h-4 w-4 rounded border-neutral-300 accent-neutral-950"
                          />
                          Aktif
                        </label>
                        {!variant.id && form.variants.length > 1 && (
                          <Button
                            size="sm"
                            variant="dangerSoft"
                            aria-label={`Hapus varian ${index + 1}`}
                            onClick={() =>
                              setForm({ ...form, variants: form.variants.filter((_, i) => i !== index) })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="SKU Unik *">
                        <Input
                          required
                          placeholder="SKU-001"
                          value={variant.sku}
                          onChange={(e) => updateVariant(index, { sku: e.target.value })}
                          className="font-mono text-xs"
                        />
                      </Field>
                      <Field label="Nama Varian *">
                        <Input
                          required
                          placeholder="Default"
                          value={variant.name}
                          onChange={(e) => updateVariant(index, { name: e.target.value })}
                        />
                      </Field>
                      <Field label="Harga (Rp) *">
                        <Input
                          type="number"
                          min={1000}
                          required
                          value={variant.price}
                          onChange={(e) => updateVariant(index, { price: Number(e.target.value) })}
                          className="tabular-nums"
                        />
                      </Field>
                      <Field label="Berat (gram) *">
                        <Input
                          type="number"
                          min={1}
                          required
                          value={variant.weight_gram}
                          onChange={(e) => updateVariant(index, { weight_gram: Number(e.target.value) })}
                          className="tabular-nums"
                        />
                      </Field>
                      <Field label="Stok Reguler *">
                        <Input
                          type="number"
                          min={0}
                          required
                          value={variant.stock_regular}
                          onChange={(e) => updateVariant(index, { stock_regular: Number(e.target.value) })}
                          className="tabular-nums"
                        />
                      </Field>
                    </div>
                  </div>
                ))}
                {isEditing && (
                  <p className="text-xs leading-relaxed text-neutral-500">
                    Varian yang sudah tersimpan tidak bisa dihapus dari sini. Nonaktifkan lewat centang
                    &quot;Aktif&quot; agar tidak tampil di katalog.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <aside className="min-w-0 xl:sticky xl:top-24">
            <Card>
              <CardHeader eyebrow="Ringkasan" title="Pratinjau Produk" />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-neutral-200 bg-stone-50 text-neutral-300">
                  {form.images[0] ? (
                    <Image
                      src={form.images[0]}
                      alt={form.name || 'Gambar utama produk'}
                      fill
                      sizes="300px"
                      className="object-cover"
                    />
                  ) : (
                    <Package className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-semibold tracking-tight text-neutral-950">
                    {form.name.trim() || 'Nama produk belum diisi'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedCategory ? (
                      <Badge tone="neutral">{selectedCategory.name}</Badge>
                    ) : (
                      <Badge tone="warning">Kategori belum dipilih</Badge>
                    )}
                    <Badge tone={form.is_active ? 'success' : 'warning'}>
                      {form.is_active ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                </div>
                <dl className="space-y-2 border-t border-neutral-100 pt-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500">Harga mulai</dt>
                    <dd className="font-semibold tabular-nums text-neutral-950">
                      {lowestPrice !== null ? formatRupiah(lowestPrice) : '-'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500">Varian</dt>
                    <dd className="font-semibold tabular-nums text-neutral-950">{form.variants.length}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500">Total stok</dt>
                    <dd className="font-semibold tabular-nums text-neutral-950">{totalStock}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500">Gambar</dt>
                    <dd className="font-semibold tabular-nums text-neutral-950">{form.images.length}</dd>
                  </div>
                </dl>
                <Switch
                  checked={form.is_active}
                  onChange={(checked) => setForm({ ...form, is_active: checked })}
                  label="Produk aktif"
                  description="Produk nonaktif tidak tampil di katalog pembeli."
                />
                {isDirty && (
                  <p className="text-xs font-medium text-amber-700" role="status">
                    Ada perubahan yang belum disimpan.
                  </p>
                )}
                <div className="hidden flex-col gap-2 xl:flex [&>button]:w-full">{actionButtons}</div>
              </div>
            </Card>
          </aside>

          <div className="sticky bottom-3 z-30 flex gap-2 rounded-2xl border border-neutral-200 bg-white/95 p-2 shadow-lift backdrop-blur xl:hidden [&>button]:flex-1">
            {actionButtons}
          </div>
        </form>
      )}

      <ConfirmModal
        open={confirmDiscard}
        title="Buang perubahan?"
        description="Perubahan pada form produk ini belum disimpan dan akan hilang bila kamu kembali ke daftar produk."
        confirmLabel="Buang Perubahan"
        cancelLabel="Tetap Mengedit"
        onConfirm={() => {
          setConfirmDiscard(false);
          initialSnapshotRef.current = JSON.stringify(form);
          router.push('/admin/products');
        }}
        onClose={() => setConfirmDiscard(false)}
      />
    </AdminShell>
  );
}
