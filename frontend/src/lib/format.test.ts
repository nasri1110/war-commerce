import { describe, expect, it } from 'vitest';
import { cn, formatDateTimeID, formatRupiah } from './format';

describe('formatRupiah', () => {
  // Intl id-ID menyisipkan non-breaking space setelah "Rp"; normalkan agar perbandingan stabil.
  const rupiah = (n: number) => formatRupiah(n).replace(/\u00A0/g, ' ');

  it('memformat angka menjadi rupiah tanpa desimal', () => {
    expect(rupiah(150000)).toBe('Rp 150.000');
    expect(rupiah(0)).toBe('Rp 0');
    expect(rupiah(1250000)).toBe('Rp 1.250.000');
  });

  it('memformat angka kecil tanpa pemisah ribuan', () => {
    expect(rupiah(999)).toBe('Rp 999');
  });
});

describe('formatDateTimeID', () => {
  it('mengembalikan "-" untuk nilai kosong', () => {
    expect(formatDateTimeID(null)).toBe('-');
    expect(formatDateTimeID(undefined)).toBe('-');
    expect(formatDateTimeID('')).toBe('-');
  });

  it('memformat ISO menjadi tanggal dan jam Bahasa Indonesia', () => {
    const hasil = formatDateTimeID('2026-12-05T10:30:00.000Z');
    expect(hasil).toContain('2026');
    expect(hasil).not.toBe('-');
  });
});

describe('cn', () => {
  it('menggabungkan class dan mengabaikan nilai falsy', () => {
    expect(cn('px-2', false, undefined, 'py-1')).toBe('px-2 py-1');
  });

  it('kelas Tailwind yang konflik dimenangkan yang terakhir', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });
});
