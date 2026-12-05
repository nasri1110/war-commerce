import { describe, expect, it } from 'vitest';
import {
  buildRefundAccountPayload,
  buyerRefundAction,
  canRefund,
  computeStoreCreditPreview,
  describeRefundMethod,
  formatRefundAccount,
  getRefundAccount,
  getRefundStatusMeta,
  maskAccountNumber,
  needsRefundAccount,
  needsRefundChoice,
  normalizeWalletResponse,
  refundMethodLabel,
  validateRefundAccountForm,
} from './refund';
import type { Order } from '@/types/api';

describe('getRefundStatusMeta', () => {
  it('memberi label Bahasa Indonesia untuk setiap status refund', () => {
    expect(getRefundStatusMeta('none').label).toBe('Tanpa Refund');
    expect(getRefundStatusMeta('pending').label).toBe('Refund Menunggu');
    expect(getRefundStatusMeta('processing').label).toBe('Refund Diproses');
    expect(getRefundStatusMeta('completed').label).toBe('Refund Selesai');
    expect(getRefundStatusMeta('failed').label).toBe('Refund Gagal');
  });

  it('status kosong dianggap tanpa refund, status tak dikenal tampil apa adanya', () => {
    expect(getRefundStatusMeta(null).label).toBe('Tanpa Refund');
    expect(getRefundStatusMeta(undefined).label).toBe('Tanpa Refund');
    expect(getRefundStatusMeta('status_baru')).toEqual({ label: 'status_baru', tone: 'neutral' });
  });
});

describe('refundMethodLabel & describeRefundMethod', () => {
  it('menerjemahkan metode refund tersimpan', () => {
    expect(refundMethodLabel('gateway')).toBe('Otomatis via Payment Gateway');
    expect(refundMethodLabel('manual_transfer')).toBe('Transfer Manual ke Rekening');
    expect(refundMethodLabel('store_credit')).toBe('Saldo Toko');
    expect(refundMethodLabel(null)).toBe('Belum Ditentukan');
  });

  it('menurunkan metode dari metode bayar bila refund_method belum ada', () => {
    expect(describeRefundMethod({ payment_method: 'qris', refund_method: null })).toContain('QRIS');
    expect(describeRefundMethod({ payment_method: 'va', refund_method: null })).toContain('Rekening Tujuan');
    expect(describeRefundMethod({ payment_method: 'cod', refund_method: null })).toContain('Pilihan Pembeli');
    expect(describeRefundMethod({ payment_method: 'cod', refund_method: 'store_credit' })).toBe('Saldo Toko');
  });

  it('Transfer Manual mengikuti pilihan pembeli seperti COD', () => {
    expect(describeRefundMethod({ payment_method: 'manual_transfer', refund_method: null })).toBe(
      'Menunggu Pilihan Pembeli (Transfer / Saldo Toko)',
    );
    expect(describeRefundMethod({ payment_method: 'manual_transfer', refund_method: 'manual_transfer' })).toBe(
      'Transfer Manual ke Rekening',
    );
    expect(describeRefundMethod({ payment_method: 'manual_transfer', refund_method: 'store_credit' })).toBe(
      'Saldo Toko',
    );
  });
});

describe('maskAccountNumber & formatRefundAccount', () => {
  it('hanya menampilkan 4 digit terakhir', () => {
    expect(maskAccountNumber('1234567890')).toBe('••••7890');
    expect(maskAccountNumber('1234 5678 90')).toBe('••••7890');
  });

  it('nomor pendek termasking penuh dan nilai kosong menjadi "-"', () => {
    expect(maskAccountNumber('123')).toBe('••••');
    expect(maskAccountNumber('')).toBe('-');
    expect(maskAccountNumber(null)).toBe('-');
  });

  it('nomor yang sudah termasking dari server tidak dimasking ulang', () => {
    expect(maskAccountNumber('••••7890')).toBe('••••7890');
    expect(maskAccountNumber('******7890')).toBe('******7890');
  });

  it('merangkai ringkasan rekening tujuan', () => {
    expect(
      formatRefundAccount({ bank: 'BCA', account_number: '1234567890', account_name: 'Arif' }),
    ).toBe('BCA ••••7890 a.n. Arif');
    expect(formatRefundAccount(null)).toBe('Belum diisi pembeli');
  });
});

describe('canRefund', () => {
  const base = { status: 'paid', refund_status: 'none' } as Pick<Order, 'status' | 'refund_status'>;

  it('pesanan lunas belum dikirim bisa di-refund', () => {
    expect(canRefund(base)).toBe(true);
    expect(canRefund({ ...base, status: 'processing' })).toBe(true);
  });

  it('pesanan belum lunas / sudah dikirim / selesai tidak bisa di-refund', () => {
    expect(canRefund({ ...base, status: 'pending_payment' })).toBe(false);
    expect(canRefund({ ...base, status: 'shipped' })).toBe(false);
    expect(canRefund({ ...base, status: 'completed' })).toBe(false);
    expect(canRefund({ ...base, status: 'cancelled' })).toBe(false);
  });

  it('pending siap diproses admin, processing/completed tidak bisa diulang, failed boleh dicoba lagi', () => {
    expect(canRefund({ ...base, refund_status: 'pending' })).toBe(true);
    expect(canRefund({ ...base, refund_status: 'processing' })).toBe(false);
    expect(canRefund({ ...base, refund_status: 'completed' })).toBe(false);
    expect(canRefund({ ...base, refund_status: 'failed' })).toBe(true);
  });
});

describe('needsRefundChoice & needsRefundAccount', () => {
  it('COD tanpa metode menunggu pilihan pembeli (status none maupun pending)', () => {
    const order = { payment_method: 'cod', refund_status: 'pending', refund_method: null } as const;
    expect(needsRefundChoice(order)).toBe(true);
    expect(needsRefundChoice({ ...order, refund_status: 'none' })).toBe(true);
    expect(needsRefundAccount({ ...order, refund_account: null })).toBe(false);
  });

  it('Transfer Manual tanpa metode menunggu pilihan pembeli seperti COD', () => {
    const order = { payment_method: 'manual_transfer', refund_status: 'pending', refund_method: null } as const;
    expect(needsRefundChoice(order)).toBe(true);
    expect(needsRefundChoice({ ...order, refund_status: 'none' })).toBe(true);
    expect(needsRefundAccount({ ...order, refund_account: null })).toBe(false);
    // Setelah memilih transfer manual, barulah menunggu rekening tujuan.
    expect(needsRefundChoice({ ...order, refund_method: 'manual_transfer' })).toBe(false);
    expect(
      needsRefundAccount({ ...order, refund_method: 'manual_transfer', refund_account: null }),
    ).toBe(true);
    expect(needsRefundChoice({ ...order, refund_method: 'store_credit' })).toBe(false);
    expect(needsRefundChoice({ ...order, refund_status: 'completed' })).toBe(false);
  });

  it('COD memilih transfer manual lalu menunggu rekening tujuan', () => {
    const order = {
      payment_method: 'cod',
      refund_status: 'pending',
      refund_method: 'manual_transfer',
      refund_account: null,
    } as const;
    expect(needsRefundChoice(order)).toBe(false);
    expect(needsRefundAccount(order)).toBe(true);
  });

  it('VA selalu menunggu rekening tujuan selama data belum diisi', () => {
    const order = {
      payment_method: 'va',
      refund_status: 'pending',
      refund_method: 'gateway',
      refund_account: null,
    } as const;
    expect(needsRefundAccount(order)).toBe(true);
    expect(needsRefundAccount({ ...order, refund_status: 'none' })).toBe(true);
    expect(
      needsRefundAccount({
        ...order,
        refund_account: { bank: 'BCA', account_number: '••••7890', account_name: 'Arif' },
      }),
    ).toBe(false);
    // Field datar dari API juga dianggap sudah terisi.
    expect(
      needsRefundAccount({
        ...order,
        refund_account_bank: 'bca',
        refund_account_number_masked: '****7890',
        refund_account_name: 'Arif',
      }),
    ).toBe(false);
  });

  it('saat refund diproses/selesai tidak ada yang ditunggu dari pembeli', () => {
    const order = {
      payment_method: 'va',
      refund_status: 'processing',
      refund_method: 'gateway',
      refund_account: null,
    } as const;
    expect(needsRefundAccount(order)).toBe(false);
    expect(needsRefundChoice({ payment_method: 'cod', refund_status: 'completed', refund_method: null })).toBe(false);
  });
});

describe('getRefundAccount & buyerRefundAction', () => {
  it('membaca rekening dari field datar API', () => {
    expect(
      getRefundAccount({
        refund_account_bank: 'bca',
        refund_account_number_masked: '****7890',
        refund_account_name: 'Arif',
      }),
    ).toEqual({ bank: 'bca', account_number: '****7890', account_name: 'Arif' });
    expect(getRefundAccount({})).toBeNull();
  });

  it('aksi pembeli hanya pada pesanan lunas belum dikirim', () => {
    const va = { status: 'paid', payment_method: 'va', refund_status: 'none', refund_method: null } as const;
    expect(buyerRefundAction(va)).toBe('account');
    expect(buyerRefundAction({ ...va, status: 'shipped' })).toBeNull();
    expect(buyerRefundAction({ ...va, payment_method: 'qris' })).toBeNull();
    expect(
      buyerRefundAction({ status: 'processing', payment_method: 'cod', refund_status: 'none', refund_method: null }),
    ).toBe('choice');
    expect(
      buyerRefundAction({
        status: 'paid',
        payment_method: 'manual_transfer',
        refund_status: 'none',
        refund_method: null,
      }),
    ).toBe('choice');
  });
});

describe('validateRefundAccountForm & buildRefundAccountPayload', () => {
  const valid = { bank: 'BCA', account_number: '1234567890', account_name: 'Arif' };

  it('form lengkap lolos validasi', () => {
    expect(validateRefundAccountForm(valid)).toBeNull();
  });

  it('menolak bank kosong, nomor non-angka, nomor terlalu pendek, nama kosong', () => {
    expect(validateRefundAccountForm({ ...valid, bank: '  ' })).toContain('bank');
    expect(validateRefundAccountForm({ ...valid, account_number: '12345abc' })).toContain('angka');
    expect(validateRefundAccountForm({ ...valid, account_number: '12345' })).toContain('6–20');
    expect(validateRefundAccountForm({ ...valid, account_name: '' })).toContain('pemilik');
  });

  it('payload membersihkan spasi dan tanda hubung pada nomor rekening', () => {
    expect(
      buildRefundAccountPayload({ bank: ' BCA ', account_number: '1234-5678 90', account_name: ' Arif ' }),
    ).toEqual({ bank: 'BCA', account_number: '1234567890', account_name: 'Arif' });
  });
});

describe('computeStoreCreditPreview', () => {
  it('saldo lebih kecil dari total dipakai seluruhnya', () => {
    expect(computeStoreCreditPreview(50000, 150000)).toEqual({
      applied: 50000,
      remaining: 100000,
      fullyCovered: false,
    });
  });

  it('saldo menutup penuh tagihan', () => {
    expect(computeStoreCreditPreview(200000, 150000)).toEqual({
      applied: 150000,
      remaining: 0,
      fullyCovered: true,
    });
    expect(computeStoreCreditPreview(150000, 150000).fullyCovered).toBe(true);
  });

  it('saldo nol / nilai tidak valid tidak menghasilkan potongan', () => {
    expect(computeStoreCreditPreview(0, 150000)).toEqual({ applied: 0, remaining: 150000, fullyCovered: false });
    expect(computeStoreCreditPreview(Number.NaN, 150000).applied).toBe(0);
    expect(computeStoreCreditPreview(50000, Number.NaN)).toEqual({ applied: 0, remaining: 0, fullyCovered: false });
  });
});

describe('normalizeWalletResponse', () => {
  it('transactions sebagai array polos + pagination dari meta', () => {
    const meta = { current_page: 1, last_page: 2, per_page: 10, total: 12, from: 1, to: 10 };
    const { wallet, pagination } = normalizeWalletResponse(
      {
        balance: 75000,
        transactions: [
          { id: 1, type: 'credit', amount: 100000, description: 'Refund pesanan', created_at: '2026-12-05T10:00:00Z' },
          { id: 2, type: 'debit', amount: 25000, description: 'Checkout', created_at: '2026-12-05T11:00:00Z' },
        ],
      },
      meta,
    );
    expect(wallet.balance).toBe(75000);
    expect(wallet.transactions).toHaveLength(2);
    expect(wallet.transactions[0]).toMatchObject({ type: 'credit', amount: 100000 });
    expect(pagination).toEqual(meta);
  });

  it('transactions sebagai paginator Laravel di dalam data', () => {
    const { wallet, pagination } = normalizeWalletResponse({
      balance: 0,
      transactions: {
        data: [{ id: 3, amount: -5000, created_at: '2026-12-05T10:00:00Z' }],
        current_page: 2,
        last_page: 3,
        per_page: 10,
        total: 21,
        from: 11,
        to: 11,
      },
    });
    expect(wallet.transactions[0]).toMatchObject({ type: 'debit', amount: 5000, description: 'Saldo terpakai' });
    expect(pagination).toMatchObject({ current_page: 2, last_page: 3, total: 21 });
  });

  it('bentuk respons backend: store_credit_balance, nominal bertanda, tipe refund/checkout, order bersarang', () => {
    const { wallet } = normalizeWalletResponse({
      store_credit_balance: 75000,
      transactions: {
        data: [
          {
            id: 1,
            type: 'refund',
            amount: 100000,
            balance_after: 100000,
            description: 'Refund pesanan WD-1',
            order: { id: 9, order_number: 'WD-1' },
            created_at: '2026-12-05T10:00:00Z',
          },
          {
            id: 2,
            type: 'checkout',
            amount: -25000,
            balance_after: 75000,
            description: null,
            order: { id: 10, order_number: 'WD-2' },
            created_at: '2026-12-05T11:00:00Z',
          },
        ],
        current_page: 1,
        last_page: 1,
        per_page: 15,
        total: 2,
        from: 1,
        to: 2,
      },
    });
    expect(wallet.balance).toBe(75000);
    expect(wallet.transactions[0]).toMatchObject({
      type: 'credit',
      amount: 100000,
      balance_after: 100000,
      order_number: 'WD-1',
    });
    expect(wallet.transactions[1]).toMatchObject({
      type: 'debit',
      amount: 25000,
      description: 'Saldo terpakai',
      order_number: 'WD-2',
    });
  });

  it('respons kosong menghasilkan saldo 0 tanpa transaksi', () => {
    const { wallet, pagination } = normalizeWalletResponse(null);
    expect(wallet).toEqual({ balance: 0, transactions: [] });
    expect(pagination).toBeNull();
  });
});
