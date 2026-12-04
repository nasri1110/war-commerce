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

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  meta: {
    server_time: string;
  };
}

const TOKEN_STORAGE_KEY = 'wardrop_auth_token';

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
  const { token, headers, ...rest } = options;
  const authToken = token !== undefined ? token : getStoredToken();

  const mergedHeaders = new Headers(headers);
  mergedHeaders.set('Accept', 'application/json');
  if (!mergedHeaders.has('Content-Type') && !(rest.body instanceof FormData)) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (authToken) {
    mergedHeaders.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    headers: mergedHeaders,
    cache: 'no-store',
  });

  const json = await res.json().catch(() => ({
    success: false,
    message: 'Respons server tidak valid.',
    error_code: 'INVALID_JSON',
  }));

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
