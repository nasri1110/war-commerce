import { ApiError, getApiBaseUrl, getStoredToken, setStoredToken, UNAUTHORIZED_EVENT } from './api';

/**
 * Unduh CSV pesanan dari endpoint admin. Endpoint-nya butuh header
 * Authorization, jadi tidak bisa pakai link <a href> telanjang:
 * fetch dulu dengan token, terima blob, lalu picu unduhan lewat
 * anchor sementara.
 */

export interface OrderExportParams {
  status?: string;
  /** Daftar status dipisah koma, mis. "paid,processing,shipped,completed". */
  statuses?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}

/** Status yang dihitung sebagai penjualan lunas (sama dengan analitik owner). */
export const SALES_STATUSES = 'paid,processing,shipped,completed';

export function buildOrderExportQuery(params: OrderExportParams): string {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.statuses) query.set('statuses', params.statuses);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.date_from) query.set('date_from', params.date_from);
  if (params.date_to) query.set('date_to', params.date_to);
  return query.toString();
}

export function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(header);
  if (!match) return fallback;
  try {
    return decodeURIComponent(match[1].trim()) || fallback;
  } catch {
    return match[1].trim() || fallback;
  }
}

/**
 * Unduh CSV sesuai filter. Mengembalikan nama file yang dipakai.
 * Melempar ApiError berbahasa Indonesia bila server menolak
 * (mis. rentang tanggal > 1 tahun) atau jaringan gagal.
 */
export async function downloadOrdersCsv(params: OrderExportParams): Promise<string> {
  const token = getStoredToken();
  const query = buildOrderExportQuery(params);
  const url = `${getApiBaseUrl()}/admin/orders/export${query ? `?${query}` : ''}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Accept: 'text/csv',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.',
      0,
      'NETWORK_ERROR',
    );
  }

  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as {
      message?: string;
      error_code?: string;
      errors?: Record<string, string[]>;
    } | null;
    if (res.status === 401 && token) {
      setStoredToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      }
    }
    throw new ApiError(
      json?.message || 'Gagal mengunduh CSV pesanan.',
      res.status,
      json?.error_code || 'EXPORT_FAILED',
      json?.errors || {},
    );
  }

  const blob = await res.blob();
  const filename = filenameFromContentDisposition(
    res.headers.get('Content-Disposition'),
    'pesanan.csv',
  );

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return filename;
}
