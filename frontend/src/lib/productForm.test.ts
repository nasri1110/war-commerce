import { describe, expect, it } from 'vitest';
import {
  buildProductPayload,
  emptyProductForm,
  slugifyCategoryName,
  validateImageFile,
  validateProductForm,
  type ProductFormState,
} from './productForm';

const validForm = (overrides: Partial<ProductFormState> = {}): ProductFormState => ({
  ...emptyProductForm(),
  name: 'Kaos Polos',
  description: 'Kaos katun premium untuk harian.',
  category_id: 3,
  images: ['https://cdn.example.com/kaos.jpg'],
  variants: [
    { sku: 'KPS-001', name: 'M', price: 99000, weight_gram: 200, stock_regular: 10, is_active: true },
  ],
  ...overrides,
});

describe('validateProductForm', () => {
  it('menerima form baru yang lengkap', () => {
    expect(validateProductForm(validForm(), false)).toBeNull();
  });

  it('mewajibkan gambar dan kategori saat membuat produk baru', () => {
    expect(validateProductForm(validForm({ images: [] }), false)).toMatch(/gambar/);
    expect(validateProductForm(validForm({ category_id: null }), false)).toMatch(/Kategori/);
  });

  it('tidak memblokir edit produk lama tanpa galeri dan tanpa kategori', () => {
    // Backend menerima update parsial: kunci images/category_id boleh absen.
    expect(validateProductForm(validForm({ images: [], category_id: null }), true)).toBeNull();
  });

  it('menolak SKU duplikat tanpa peduli kapitalisasi', () => {
    const form = validForm({
      variants: [
        { sku: 'KPS-001', name: 'M', price: 99000, weight_gram: 200, stock_regular: 10, is_active: true },
        { sku: 'kps-001', name: 'L', price: 99000, weight_gram: 200, stock_regular: 10, is_active: true },
      ],
    });
    expect(validateProductForm(form, false)).toMatch(/dipakai dua kali/);
  });

  it('menolak harga di bawah minimum, berat nol, dan stok negatif', () => {
    const base = validForm().variants[0];
    expect(validateProductForm(validForm({ variants: [{ ...base, price: 500 }] }), false)).toMatch(/harga/);
    expect(validateProductForm(validForm({ variants: [{ ...base, weight_gram: 0 }] }), false)).toMatch(/berat/);
    expect(validateProductForm(validForm({ variants: [{ ...base, stock_regular: -1 }] }), false)).toMatch(/stok/);
  });
});

describe('buildProductPayload', () => {
  it('mengirim gambar pertama sebagai thumbnail_url', () => {
    const payload = buildProductPayload(
      validForm({ images: ['https://a/1.jpg', 'https://a/2.jpg'] }),
      false,
    );
    expect(payload.images).toEqual(['https://a/1.jpg', 'https://a/2.jpg']);
    expect(payload.thumbnail_url).toBe('https://a/1.jpg');
    expect(payload.category_id).toBe(3);
  });

  it('menghilangkan images dan category_id saat edit produk lama yang belum punya keduanya', () => {
    // Backend menolak images: [] (min:1) dan category_id: null
    // (sometimes+required); kunci absen berarti tidak diubah.
    const payload = buildProductPayload(validForm({ images: [], category_id: null }), true);
    expect(payload).not.toHaveProperty('images');
    expect(payload).not.toHaveProperty('thumbnail_url');
    expect(payload).not.toHaveProperty('category_id');
  });

  it('tetap mengirim images saat edit bila galeri terisi', () => {
    const payload = buildProductPayload(validForm(), true);
    expect(payload.images).toEqual(['https://cdn.example.com/kaos.jpg']);
    expect(payload.thumbnail_url).toBe('https://cdn.example.com/kaos.jpg');
  });

  it('menyertakan id hanya untuk varian tersimpan', () => {
    const payload = buildProductPayload(
      validForm({
        variants: [
          { id: 7, sku: 'KPS-001', name: 'M', price: 99000, weight_gram: 200, stock_regular: 10, is_active: true },
          { sku: 'KPS-002', name: 'L', price: 99000, weight_gram: 200, stock_regular: 10, is_active: false },
        ],
      }),
      true,
    );
    const variants = payload.variants as Array<Record<string, unknown>>;
    expect(variants[0].id).toBe(7);
    expect(variants[1]).not.toHaveProperty('id');
    expect(variants[1].is_active).toBe(false);
  });
});

describe('slugifyCategoryName', () => {
  it('menurunkan huruf kapital dan merapikan spasi ganda', () => {
    expect(slugifyCategoryName('Sepatu  Lari Pria')).toBe('sepatu-lari-pria');
  });

  it('melipat aksen ke huruf dasar seperti Str::slug', () => {
    expect(slugifyCategoryName('Café Crème')).toBe('cafe-creme');
  });

  it("mengubah '@' menjadi 'at' seperti Str::slug", () => {
    expect(slugifyCategoryName('Kaos @ Premium')).toBe('kaos-at-premium');
  });

  it('membuang karakter khusus di tepi', () => {
    expect(slugifyCategoryName('--Baju (Baru)!!--')).toBe('baju-baru');
  });
});

describe('validateImageFile', () => {
  it('menerima JPG/PNG/WebP di bawah 2 MB', () => {
    expect(validateImageFile({ name: 'a.jpg', type: 'image/jpeg', size: 1024 })).toBeNull();
    expect(validateImageFile({ name: 'a.webp', type: 'image/webp', size: 2 * 1024 * 1024 })).toBeNull();
  });

  it('menolak tipe selain gambar yang didukung', () => {
    expect(validateImageFile({ name: 'a.gif', type: 'image/gif', size: 1024 })).toMatch(/bukan gambar/);
    expect(validateImageFile({ name: 'a.pdf', type: 'application/pdf', size: 1024 })).toMatch(/bukan gambar/);
  });

  it('menolak file di atas 2 MB', () => {
    expect(validateImageFile({ name: 'a.png', type: 'image/png', size: 2 * 1024 * 1024 + 1 })).toMatch(/2 MB/);
  });
});
