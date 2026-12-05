import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRupiah(amount: number): string {
  // Nilai tidak valid (NaN/Infinity dari data API yang rusak) jangan sampai
  // tampil sebagai "Rp NaN" ke pengguna.
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

/**
 * Waktu relatif Bahasa Indonesia untuk notifikasi ("5 menit lalu").
 * Nilai kosong/tidak valid menghasilkan "-" seperti formatDateTimeID,
 * dan waktu di masa depan (selisih jam server) ditampilkan "baru saja".
 */
export function formatRelativeTimeID(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || Number.isNaN(now.getTime())) return '-';

  const diffSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diffSeconds < 60) return 'baru saja';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} menit lalu`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} hari lalu`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} minggu lalu`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} bulan lalu`;
  return `${Math.floor(diffDays / 365)} tahun lalu`;
}

export function formatDateTimeID(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  // String tanggal tidak valid menghasilkan "Invalid Date" bila langsung diformat.
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
