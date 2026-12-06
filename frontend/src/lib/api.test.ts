import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFetch,
  ApiError,
  getStoredRefreshToken,
  getStoredToken,
  setStoredSession,
  setStoredToken,
  UNAUTHORIZED_EVENT,
} from './api';

function mockJsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('apiFetch', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengembalikan envelope saat respons sukses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockJsonResponse(200, { success: true, message: 'OK', data: { id: 1 }, meta: { server_time: '2026-12-05T10:00:00Z' } }),
      ),
    );
    const res = await apiFetch<{ id: number }>('/products');
    expect(res.data.id).toBe(1);
  });

  it('mengirim header Authorization dari token tersimpan', async () => {
    setStoredToken('token-abc');
    const fetchMock = vi.fn(async () =>
      mockJsonResponse(200, { success: true, message: 'OK', data: {}, meta: { server_time: '' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/me');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-abc');
  });

  it('melempar ApiError dengan pesan server saat respons gagal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockJsonResponse(422, { success: false, message: 'Data tidak valid.', error_code: 'VALIDATION', errors: {} })),
    );
    await expect(apiFetch('/checkout', { method: 'POST' })).rejects.toMatchObject({
      message: 'Data tidak valid.',
      status: 422,
      errorCode: 'VALIDATION',
    });
  });

  it('membungkus kegagalan jaringan menjadi ApiError NETWORK_ERROR berbahasa Indonesia', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const err = await apiFetch('/products').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).errorCode).toBe('NETWORK_ERROR');
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).message).not.toContain('Failed to fetch');
  });

  it('401 pada endpoint terproteksi membersihkan token dan memicu event unauthorized', async () => {
    setStoredToken('token-kedaluwarsa');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockJsonResponse(401, { success: false, message: 'Unauthenticated.', error_code: 'UNAUTHENTICATED' })),
    );
    const listener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);
    await expect(apiFetch('/orders')).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener(UNAUTHORIZED_EVENT, listener);
    expect(getStoredToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('401 pada endpoint auth (login gagal) tidak membersihkan sesi yang aktif', async () => {
    setStoredToken('token-aktif');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockJsonResponse(401, { success: false, message: 'Kredensial salah.', error_code: 'INVALID_CREDENTIALS' })),
    );
    const listener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);
    await expect(apiFetch('/auth/login', { method: 'POST', token: null })).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener(UNAUTHORIZED_EVENT, listener);
    expect(getStoredToken()).toBe('token-aktif');
    expect(listener).not.toHaveBeenCalled();
  });

  it('401 memicu refresh token lalu mengulang request dengan token baru', async () => {
    setStoredSession({ token: 'access-lama', refresh_token: 'refresh-1', expires_in: 3600 });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/auth/refresh')) {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer refresh-1');
        return mockJsonResponse(200, {
          success: true,
          message: 'Sesi diperbarui.',
          data: { token: 'access-baru', refresh_token: 'refresh-2', expires_in: 3600, user: {} },
          meta: { server_time: '' },
        });
      }
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth === 'Bearer access-baru') {
        return mockJsonResponse(200, { success: true, message: 'OK', data: { id: 7 }, meta: { server_time: '' } });
      }
      return mockJsonResponse(401, { success: false, message: 'Unauthenticated.', error_code: 'UNAUTHENTICATED' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<{ id: number }>('/orders');
    expect(res.data.id).toBe(7);
    expect(getStoredToken()).toBe('access-baru');
    expect(getStoredRefreshToken()).toBe('refresh-2');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('401 dengan refresh gagal membersihkan sesi dan memicu event unauthorized', async () => {
    setStoredSession({ token: 'access-lama', refresh_token: 'refresh-mati', expires_in: 3600 });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockJsonResponse(401, { success: false, message: 'Unauthenticated.', error_code: 'UNAUTHENTICATED' })),
    );
    const listener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);
    await expect(apiFetch('/orders')).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener(UNAUTHORIZED_EVENT, listener);
    expect(getStoredToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('dua request bersamaan yang kena 401 berbagi satu panggilan refresh', async () => {
    setStoredSession({ token: 'access-lama', refresh_token: 'refresh-1', expires_in: 3600 });
    let refreshCalls = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return mockJsonResponse(200, {
          success: true,
          message: 'Sesi diperbarui.',
          data: { token: 'access-baru', refresh_token: 'refresh-2', expires_in: 3600, user: {} },
          meta: { server_time: '' },
        });
      }
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth === 'Bearer access-baru') {
        return mockJsonResponse(200, { success: true, message: 'OK', data: {}, meta: { server_time: '' } });
      }
      return mockJsonResponse(401, { success: false, message: 'Unauthenticated.', error_code: 'UNAUTHENTICATED' });
    });
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([apiFetch('/orders'), apiFetch('/cart')]);
    expect(refreshCalls).toBe(1);
    expect(getStoredToken()).toBe('access-baru');
  });

  it('access token yang sudah kedaluwarsa di-refresh proaktif sebelum request', async () => {
    setStoredSession({ token: 'access-lama', refresh_token: 'refresh-1', expires_in: 3600 });
    window.localStorage.setItem('wardrop_access_token_expires_at', String(Date.now() - 1000));
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(String(url));
      if (String(url).endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          message: 'Sesi diperbarui.',
          data: { token: 'access-baru', refresh_token: 'refresh-2', expires_in: 3600, user: {} },
          meta: { server_time: '' },
        });
      }
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access-baru');
      return mockJsonResponse(200, { success: true, message: 'OK', data: { id: 3 }, meta: { server_time: '' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<{ id: number }>('/checkout');
    expect(res.data.id).toBe(3);
    expect(calls[0]).toContain('/auth/refresh');
    expect(calls[1]).toContain('/checkout');
  });

  it('respons bukan JSON menghasilkan ApiError INVALID_JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 500,
            json: async () => {
              throw new SyntaxError('Unexpected token');
            },
          }) as unknown as Response,
      ),
    );
    await expect(apiFetch('/products')).rejects.toMatchObject({ status: 500 });
  });
});
