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

/**
 * Pasangan token pola enterprise: access token berumur pendek
 * (default 60 menit) untuk akses API, refresh token berumur panjang
 * (default 30 hari, dirotasi server setiap dipakai) untuk memperbarui
 * sesi tanpa login ulang.
 */
export interface TokenPair {
  token: string;
  refresh_token: string;
  expires_in: number;
}

const TOKEN_STORAGE_KEY = 'wardrop_auth_token';
const REFRESH_TOKEN_STORAGE_KEY = 'wardrop_refresh_token';
const ACCESS_EXPIRES_AT_STORAGE_KEY = 'wardrop_access_token_expires_at';

/** Dikirim ke window saat API membalas 401 agar AuthContext membersihkan sesi. */
export const UNAUTHORIZED_EVENT = 'wardrop:unauthorized';

/** Dikirim ke window setelah refresh token berhasil agar AuthContext menyinkronkan state. */
export const TOKEN_REFRESHED_EVENT = 'wardrop:token-refreshed';

const REQUEST_TIMEOUT_MS = 20_000;

/** Refresh proaktif dilakukan bila access token kedaluwarsa dalam rentang ini. */
const PROACTIVE_REFRESH_WINDOW_MS = 60_000;

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

/** Waktu kedaluwarsa access token (epoch ms) menurut expires_in dari server. */
export function getAccessTokenExpiresAt(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(ACCESS_EXPIRES_AT_STORAGE_KEY);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : null;
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    // Sesi dibersihkan: refresh token & penanda kedaluwarsa ikut dibuang
    // agar sesi lama tidak bisa dihidupkan lagi.
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(ACCESS_EXPIRES_AT_STORAGE_KEY);
  }
}

/** Simpan pasangan token dari respons login/verify-otp/refresh. */
export function setStoredSession(pair: TokenPair | null): void {
  if (typeof window === 'undefined') return;
  if (!pair) {
    setStoredToken(null);
    return;
  }
  window.localStorage.setItem(TOKEN_STORAGE_KEY, pair.token);
  window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, pair.refresh_token);
  if (pair.expires_in > 0) {
    window.localStorage.setItem(
      ACCESS_EXPIRES_AT_STORAGE_KEY,
      String(Date.now() + pair.expires_in * 1000),
    );
  } else {
    window.localStorage.removeItem(ACCESS_EXPIRES_AT_STORAGE_KEY);
  }
}

function isAccessTokenExpired(): boolean {
  const expiresAt = getAccessTokenExpiresAt();
  return expiresAt !== null && Date.now() >= expiresAt;
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Tukar refresh token dengan pasangan token baru. Single-flight:
 * request bersamaan yang sama-sama kena 401 berbagi satu panggilan
 * refresh yang sama — penting karena server merotasi refresh token
 * dan pemakaian ulang token lama dianggap pencurian (semua sesi
 * dicabut), jadi refresh ganda harus dicegah.
 */
export async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async (): Promise<boolean> => {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) return false;

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${refreshToken}`,
        },
        cache: 'no-store',
        signal: timeoutController.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data?.token || !json?.data?.refresh_token) {
        return false;
      }
      setStoredSession({
        token: json.data.token,
        refresh_token: json.data.refresh_token,
        expires_in: Number(json.data.expires_in) || 0,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(TOKEN_REFRESHED_EVENT));
      }
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeoutId);
    }
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

/**
 * Pastikan access token masih segar; refresh proaktif bila sudah
 * kedaluwarsa atau akan kedaluwarsa dalam 60 detik. Dipanggil
 * berkala oleh AuthContext dan sebelum request API.
 */
export async function ensureFreshAccessToken(): Promise<boolean> {
  if (!getStoredToken() || !getStoredRefreshToken()) return false;
  const expiresAt = getAccessTokenExpiresAt();
  if (expiresAt !== null && Date.now() < expiresAt - PROACTIVE_REFRESH_WINDOW_MS) {
    return true;
  }
  if (expiresAt === null) return true;
  return refreshAccessToken();
}

interface FetchResult {
  res: Response;
  json: {
    success?: boolean;
    message?: string;
    error_code?: string;
    errors?: Record<string, string[]>;
    data?: unknown;
  };
}

async function performFetch(
  path: string,
  options: RequestInit,
  authToken: string | null,
): Promise<FetchResult> {
  const { headers, signal, ...rest } = options;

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

  return { res, json };
}

function clearSessionAndNotify(): void {
  setStoredToken(null);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<ApiEnvelope<T>> {
  const { token, ...fetchOptions } = options;
  const tokenFromStorage = token === undefined;
  let authToken = token !== undefined ? token : getStoredToken();
  // 401 pada endpoint auth (mis. password salah saat login) bukan berarti sesi
  // yang sedang aktif kedaluwarsa, jadi jangan bersihkan sesi untuk jalur itu.
  const isAuthEndpoint = path.startsWith('/auth/');

  // Access token dari storage sudah kedaluwarsa: refresh dulu agar
  // request (mis. checkout war) tidak gagal di tengah jalan.
  if (tokenFromStorage && authToken && !isAuthEndpoint && isAccessTokenExpired()) {
    if (await refreshAccessToken()) {
      authToken = getStoredToken();
    }
  }

  let { res, json } = await performFetch(path, fetchOptions, authToken);

  if (res.status === 401 && authToken && !isAuthEndpoint) {
    // Hanya tangani bila token yang ditolak adalah token sesi saat ini.
    // Bila sesi sudah berganti (logout/login lain) saat request berjalan,
    // jangan ganggu sesi baru.
    if (getStoredToken() === authToken) {
      // Access token kedaluwarsa/dicabut: coba refresh sekali, lalu
      // ulangi request asli dengan token baru.
      if (await refreshAccessToken()) {
        const retry = await performFetch(path, fetchOptions, getStoredToken());
        res = retry.res;
        json = retry.json;
      }
      if (res.status === 401) {
        // Refresh gagal atau token baru pun ditolak: sesi benar-benar
        // berakhir — bersihkan sesi lokal dan beri tahu AuthContext
        // agar halaman terproteksi mengarahkan pengguna ke login.
        clearSessionAndNotify();
      }
    }
  }

  if (!res.ok || json.success === false) {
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
 * dari Blob ini. Perilaku 401 sama seperti apiFetch (refresh sekali,
 * lalu bersihkan sesi bila tetap gagal).
 */
export async function apiFetchBlob(path: string): Promise<Blob> {
  const attempt = async (authToken: string | null): Promise<Response> => {
    const headers = new Headers();
    if (authToken) {
      headers.set('Authorization', `Bearer ${authToken}`);
    }

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

    try {
      return await fetch(`${getApiBaseUrl()}${path}`, {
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
  };

  let authToken = getStoredToken();
  if (authToken && isAccessTokenExpired() && (await refreshAccessToken())) {
    authToken = getStoredToken();
  }

  let res = await attempt(authToken);

  if (res.status === 401 && authToken && getStoredToken() === authToken) {
    if (await refreshAccessToken()) {
      res = await attempt(getStoredToken());
    }
    if (res.status === 401) {
      clearSessionAndNotify();
    }
  }

  if (!res.ok) {
    throw new ApiError('Gagal memuat file.', res.status, 'FILE_FETCH_FAILED');
  }

  return res.blob();
}
