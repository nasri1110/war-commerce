/**
 * Logika murni form produk admin: validasi klien, pembentukan payload,
 * pratinjau slug kategori, dan validasi file gambar. Dipisah dari halaman
 * agar bisa diuji unit tanpa me-render panel admin.
 */

export type VariantForm = {
  id?: number;
  sku: string;
  name: string;
  price: number;
  weight_gram: number;
  stock_regular: number;
  is_active: boolean;
};

export type ProductFormState = {
  name: string;
  description: string;
  category_id: number | null;
  // Galeri gambar (URL). Gambar pertama adalah gambar utama dan
  // dikirim juga sebagai thumbnail_url untuk kartu katalog.
  images: string[];
  is_active: boolean;
  variants: VariantForm[];
};

export const emptyVariant = (): VariantForm => ({
  sku: '',
  name: 'Default',
  price: 250000,
  weight_gram: 500,
  stock_regular: 20,
  is_active: true,
});

export const emptyProductForm = (): ProductFormState => ({
  name: '',
  description: '',
  category_id: null,
  images: [],
  is_active: true,
  variants: [emptyVariant()],
});

/**
 * Validasi klien seperlunya agar error yang jelas tidak perlu menunggu
 * 422 dari server. SKU disimpan backend dalam huruf besar, jadi duplikat
 * dicek tanpa peduli kapitalisasi.
 *
 * Saat edit, backend menerima update parsial: `images` dan `category_id`
 * boleh tidak dikirim sama sekali. Produk lama yang belum punya galeri
 * atau kategori karena itu tidak boleh terblokir hanya untuk mengubah
 * field lain — kewajiban gambar/kategori hanya berlaku saat membuat baru.
 */
export function validateProductForm(form: ProductFormState, isEditing: boolean): string | null {
  if (!form.name.trim()) return 'Nama produk wajib diisi.';
  if (!isEditing && !form.category_id) return 'Kategori produk wajib dipilih.';
  if (form.description.trim().length < 10) return 'Deskripsi produk wajib diisi (minimal 10 karakter).';
  if (!isEditing && form.images.length === 0) return 'Produk wajib punya minimal satu gambar.';
  if (form.variants.length === 0) return 'Produk harus punya minimal satu varian.';
  const seenSku = new Set<string>();
  for (const [i, v] of form.variants.entries()) {
    const label = `Varian ${i + 1}`;
    if (!v.sku.trim()) return `${label}: SKU wajib diisi.`;
    const sku = v.sku.trim().toUpperCase();
    if (seenSku.has(sku)) return `${label}: SKU "${sku}" dipakai dua kali dalam form ini.`;
    seenSku.add(sku);
    if (!v.name.trim()) return `${label}: nama varian wajib diisi.`;
    if (!Number.isFinite(v.price) || v.price < 1000) return `${label}: harga minimal Rp1.000.`;
    if (!Number.isFinite(v.weight_gram) || v.weight_gram < 1) return `${label}: berat minimal 1 gram.`;
    if (!Number.isFinite(v.stock_regular) || v.stock_regular < 0) return `${label}: stok tidak boleh negatif.`;
  }
  return null;
}

/**
 * Payload simpan produk. Saat edit, field yang dikosongkan admin
 * (galeri habis / kategori belum dipilih pada produk lama) TIDAK dikirim:
 * backend menolak `images: []` (min:1) dan `category_id: null`
 * (sometimes+required), sedangkan kunci yang absen berarti "tidak diubah".
 */
export function buildProductPayload(form: ProductFormState, isEditing: boolean) {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    description: form.description.trim(),
    is_active: form.is_active,
    variants: form.variants.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      sku: v.sku.trim(),
      name: v.name.trim(),
      price: Number(v.price),
      weight_gram: Number(v.weight_gram),
      stock_regular: Number(v.stock_regular),
      is_active: v.is_active,
    })),
  };
  if (form.category_id) {
    payload.category_id = form.category_id;
  } else if (!isEditing) {
    payload.category_id = form.category_id;
  }
  if (form.images.length > 0) {
    payload.images = form.images;
    payload.thumbnail_url = form.images[0];
  } else if (!isEditing) {
    payload.images = form.images;
    payload.thumbnail_url = null;
  }
  return payload;
}

/**
 * Pratinjau slug otomatis, meniru Str::slug di backend: huruf kecil,
 * aksen dilipat ke huruf dasar, '@' menjadi 'at', dan rangkaian karakter
 * non-alfanumerik menjadi satu tanda hubung.
 */
export function slugifyCategoryName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/@/g, ' at ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Validasi file gambar SEBELUM upload; null berarti lolos. */
export function validateImageFile(file: { name: string; type: string; size: number }): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return `"${file.name}" bukan gambar JPG/PNG/WebP yang didukung.`;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `"${file.name}" melebihi batas 2 MB.`;
  }
  return null;
}
