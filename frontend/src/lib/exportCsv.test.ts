import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildOrderExportQuery,
  downloadOrdersCsv,
  filenameFromContentDisposition,
  SALES_STATUSES,
} from './exportCsv';
import { ApiError, setStoredToken } from './api';

describe('buildOrderExportQuery', () => {
  it('hanya menyertakan filter yang terisi', () => {
    expect(buildOrderExportQuery({})).toBe('');
    expect(buildOrderExportQuery({ status: 'paid' })).toBe('status=paid');
    expect(
      buildOrderExportQuery({
        status: 'shipped',
        search: '  budi  ',
        date_from: '2026-12-01',
        date_to: '2026-12-31',
      }),
    ).toBe('status=shipped&search=budi&date_from=2026-12-01&date_to=2026-12-31');
  });

  it('mengirim daftar status penjualan owner apa adanya', () => {
    const query = buildOrderExportQuery({ statuses: SALES_STATUSES });
    expect(new URLSearchParams(query).get('statuses')).toBe('paid,processing,shipped,completed');
  });
});

describe('filenameFromContentDisposition', () => {
  it('mengambil nama file dari header attachment', () => {
    expect(
      filenameFromContentDisposition('attachment; filename="pesanan-20261205-172600.csv"', 'x.csv'),
    ).toBe('pesanan-20261205-172600.csv');
    expect(filenameFromContentDisposition('attachment; filename=pesanan.csv', 'x.csv')).toBe(
      'pesanan.csv',
    );
  });

  it('memakai fallback bila header kosong/tidak dikenal', () => {
    expect(filenameFromContentDisposition(null, 'pesanan.csv')).toBe('pesanan.csv');
    expect(filenameFromContentDisposition('inline', 'pesanan.csv')).toBe('pesanan.csv');
  });
});

describe('downloadOrdersCsv', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengunduh blob dengan header Authorization dan memicu anchor download', async () => {
    setStoredToken('token-admin');
    const blob = new Blob(['a,b\n1,2'], { type: 'text/csv' });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({
        'Content-Disposition': 'attachment; filename="pesanan-2026-12-01_sampai_2026-12-31.csv"',
      }),
      blob: async () => blob,
      json: async () => ({}),
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-url'),
      revokeObjectURL: vi.fn(),
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const filename = await downloadOrdersCsv({
      status: 'paid',
      date_from: '2026-12-01',
      date_to: '2026-12-31',
    });

    expect(filename).toBe('pesanan-2026-12-01_sampai_2026-12-31.csv');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/admin/orders/export?status=paid&date_from=2026-12-01&date_to=2026-12-31');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-admin');
  });

  it('melempar ApiError dengan pesan server saat export ditolak', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 422,
      headers: new Headers(),
      blob: async () => new Blob([]),
      json: async () => ({
        success: false,
        message: 'Rentang tanggal export maksimal 1 tahun. Persempit rentangnya lalu coba lagi.',
        error_code: 'EXPORT_RANGE_TOO_LARGE',
        errors: {},
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      downloadOrdersCsv({ date_from: '2024-01-01', date_to: '2026-01-02' }),
    ).rejects.toMatchObject({
      status: 422,
      errorCode: 'EXPORT_RANGE_TOO_LARGE',
    } satisfies Partial<ApiError>);
  });

  it('membungkus kegagalan jaringan menjadi ApiError NETWORK_ERROR', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    await expect(downloadOrdersCsv({})).rejects.toMatchObject({
      status: 0,
      errorCode: 'NETWORK_ERROR',
    } satisfies Partial<ApiError>);
  });
});
