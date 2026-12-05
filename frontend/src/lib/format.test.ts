import { describe, expect, it } from 'vitest';
import { cn, formatDateTimeID, formatRelativeTimeID, formatRupiah } from './format';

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

  it('nilai tidak valid (NaN/Infinity) ditampilkan sebagai Rp 0, bukan "Rp NaN"', () => {
    expect(rupiah(Number.NaN)).toBe('Rp 0');
    expect(rupiah(Number.POSITIVE_INFINITY)).toBe('Rp 0');
    expect(rupiah(Number.NEGATIVE_INFINITY)).toBe('Rp 0');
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

  it('mengembalikan "-" untuk string tanggal tidak valid, bukan "Invalid Date"', () => {
    expect(formatDateTimeID('bukan-tanggal')).toBe('-');
    expect(formatDateTimeID('2026-13-45T99:99:99Z')).toBe('-');
  });
});

describe('formatRelativeTimeID', () => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  it('kurang dari semenit (dan waktu masa depan) ditampilkan "baru saja"', () => {
    expect(formatRelativeTimeID(ago(5 * SECOND), now)).toBe('baru saja');
    expect(formatRelativeTimeID(ago(59 * SECOND), now)).toBe('baru saja');
    expect(formatRelativeTimeID(ago(-5 * MINUTE), now)).toBe('baru saja');
  });

  it('menampilkan menit, jam, dan hari lalu', () => {
    expect(formatRelativeTimeID(ago(5 * MINUTE), now)).toBe('5 menit lalu');
    expect(formatRelativeTimeID(ago(59 * MINUTE), now)).toBe('59 menit lalu');
    expect(formatRelativeTimeID(ago(1 * HOUR), now)).toBe('1 jam lalu');
    expect(formatRelativeTimeID(ago(23 * HOUR), now)).toBe('23 jam lalu');
    expect(formatRelativeTimeID(ago(2 * DAY), now)).toBe('2 hari lalu');
  });

  it('menampilkan minggu, bulan, dan tahun lalu', () => {
    expect(formatRelativeTimeID(ago(7 * DAY), now)).toBe('1 minggu lalu');
    expect(formatRelativeTimeID(ago(21 * DAY), now)).toBe('3 minggu lalu');
    expect(formatRelativeTimeID(ago(30 * DAY), now)).toBe('1 bulan lalu');
    expect(formatRelativeTimeID(ago(90 * DAY), now)).toBe('3 bulan lalu');
    expect(formatRelativeTimeID(ago(365 * DAY), now)).toBe('1 tahun lalu');
    expect(formatRelativeTimeID(ago(800 * DAY), now)).toBe('2 tahun lalu');
  });

  it('mengembalikan "-" untuk nilai kosong atau tanggal tidak valid', () => {
    expect(formatRelativeTimeID(null, now)).toBe('-');
    expect(formatRelativeTimeID(undefined, now)).toBe('-');
    expect(formatRelativeTimeID('', now)).toBe('-');
    expect(formatRelativeTimeID('bukan-tanggal', now)).toBe('-');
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
