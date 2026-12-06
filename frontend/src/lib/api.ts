export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly errorCode: string = 'ERROR',
    public readonly errors: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export interface PaginationMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
  from: number | null;
  to: number | null;
}

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  meta: {
    server_time: string;
    pagination?: PaginationMeta;
    // Sisa stok per item war pada endpoint antrean persetujuan admin.
    event_items?: Array<{ id: number; allocated_stock: number; remaining_stock: number }>;
    // Ambang stok menipis pada endpoint daftar stok menipis admin.
    low_stock_threshold?: number;
  };
}

const TOKEN_STORAGE_KEY = 'wardrop_auth_token';

/** Dikirim ke window saat API membalas 401 agar AuthContext membersihkan sesi. */
export const UNAUTHORIZED_EVENT = 'wardrop:unauthorized';

const REQUEST_TIMEOUT_MS = 20_000;

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<ApiEnvelope<T>> {
  const { token, headers, signal, ...rest } = options;
  const authToken = token !== undefined ? token : getStoredToken();

  const mergedHeaders = new Headers(headers);
  mergedHeaders.set('Accept', 'application/json');
  if (!mergedHeaders.has('Content-Type') && !(rest.body instanceof FormData)) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (authToken) {
    mergedHeaders.set('Authorization', `Bearer ${authToken}`);
  }

  // Timeout bawaan agar halaman tidak menggantung selamanya saat server tidak merespons.
  // Signal dari pemanggil (bila ada) tetap dihormati.
  const timeoutController = signal ? null : new AbortController();
  const timeoutId = timeoutController
    ? setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS)
    : null;

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      ...rest,
      headers: mergedHeaders,
      cache: 'no-store',
      signal: signal ?? timeoutController?.signal,
    });
  } catch (err) {
    // Kegagalan jaringan/timeout bukan ApiError dari server; bungkus agar
    // pemanggil selalu menerima pesan Bahasa Indonesia yang konsisten.
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Permintaan ke server terlalu lama. Periksa koneksi lalu coba lagi.', 0, 'TIMEOUT');
    }
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.', 0, 'NETWORK_ERROR');
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const json = await res.json().catch(() => ({
    success: false,
    message: 'Respons server tidak valid.',
    error_code: 'INVALID_JSON',
  }));

  if (!res.ok || json.success === false) {
    // 401 pada endpoint auth (mis. password salah saat login) bukan berarti sesi
    // yang sedang aktif kedaluwarsa, jadi jangan bersihkan sesi untuk jalur itu.
    const isAuthEndpoint = path.startsWith('/auth/');
    if (res.status === 401 && authToken && !isAuthEndpoint) {
      // Token kedaluwarsa/dicabut: bersihkan sesi lokal dan beri tahu AuthContext
      // agar halaman terproteksi mengarahkan pengguna ke login, bukan macet.
      setStoredToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      }
    }
    throw new ApiError(
      json.message || 'Terjadi kesalahan pada server.',
      res.status,
      json.error_code || 'API_ERROR',
      json.errors || {},
    );
  }

  return json as ApiEnvelope<T>;
}

/**
 * Ambil file biner terautentikasi (mis. bukti transfer di disk privat)
 * sebagai Blob. File sensitif tidak lagi punya URL publik, jadi
 * <img src> biasa tidak bisa dipakai — pemanggil membuat object URL
 * dari Blob ini. Perilaku 401 sama seperti apiFetch.
 */
export async function apiFetchBlob(path: string): Promise<Blob> {
  const authToken = getStoredToken();
  const headers = new Headers();
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      headers,
      cache: 'no-store',
      signal: timeoutController.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Permintaan ke server terlalu lama. Periksa koneksi lalu coba lagi.', 0, 'TIMEOUT');
    }
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.', 0, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    if (res.status === 401 && authToken) {
      setStoredToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      }
    }
    throw new ApiError('Gagal memuat file.', res.status, 'FILE_FETCH_FAILED');
  }

  return res.blob();
}
