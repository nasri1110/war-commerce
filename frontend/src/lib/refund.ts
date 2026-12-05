import type {
  Order,
  PaymentMethod,
  RefundAccount,
  RefundMethod,
  RefundStatus,
  Wallet,
  WalletTransaction,
} from '@/types/api';
import type { PaginationMeta } from './api';

export type RefundTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const REFUND_STATUS_META: Record<RefundStatus, { label: string; tone: RefundTone }> = {
  none: { label: 'Tanpa Refund', tone: 'neutral' },
  pending: { label: 'Refund Menunggu', tone: 'warning' },
  processing: { label: 'Refund Diproses', tone: 'info' },
  completed: { label: 'Refund Selesai', tone: 'success' },
  failed: { label: 'Refund Gagal', tone: 'danger' },
};

/** Label + tone badge status refund. Status tak dikenal tampil apa adanya. */
export function getRefundStatusMeta(status: RefundStatus | string | null | undefined): {
  label: string;
  tone: RefundTone;
} {
  if (!status) return REFUND_STATUS_META.none;
  return REFUND_STATUS_META[status as RefundStatus] ?? { label: status, tone: 'neutral' };
}

/** Label Bahasa Indonesia untuk metode refund yang tersimpan di pesanan. */
export function refundMethodLabel(method: RefundMethod | string | null | undefined): string {
  switch (method) {
    case 'gateway':
      return 'Otomatis via Payment Gateway';
    case 'manual_transfer':
      return 'Transfer Manual ke Rekening';
    case 'store_credit':
      return 'Saldo Toko';
    default:
      return method ? String(method) : 'Belum Ditentukan';
  }
}

/**
 * Metode refund yang akan dipakai, diturunkan dari metode bayar pesanan:
 * QRIS/VA kembali lewat gateway (VA butuh rekening tujuan dari pembeli),
 * COD dan Transfer Manual mengikuti pilihan pembeli (transfer manual
 * atau saldo toko) karena keduanya tidak punya jalur gateway.
 */
export function describeRefundMethod(order: Pick<Order, 'payment_method' | 'refund_method'>): string {
  if (order.refund_method) return refundMethodLabel(order.refund_method);
  switch (order.payment_method) {
    case 'qris':
      return 'Otomatis via Payment Gateway (QRIS)';
    case 'va':
      return 'Via Payment Gateway ke Rekening Tujuan';
    case 'cod':
    case 'manual_transfer':
      return 'Menunggu Pilihan Pembeli (Transfer / Saldo Toko)';
    case 'store_credit':
      return 'Saldo Toko (lunas penuh dengan saldo)';
    default:
      return 'Belum Ditentukan';
  }
}

/**
 * Masking nomor rekening untuk tampilan: hanya 4 digit terakhir yang terlihat.
 * Server sudah mengirim termasking; helper ini lapis kedua agar nomor utuh
 * tidak pernah tampil bila suatu saat server mengirim apa adanya.
 */
export function maskAccountNumber(raw: string | null | undefined): string {
  if (!raw) return '-';
  const cleaned = raw.replace(/\s+/g, '');
  // Sudah termasking dari server (mengandung • atau *) — tampilkan apa adanya.
  if (/[•*]/.test(cleaned)) return cleaned;
  if (cleaned.length <= 4) return '••••';
  return `••••${cleaned.slice(-4)}`;
}

/** Ringkasan rekening tujuan: "BCA ••••1234 a.n. Nama Pemilik". */
export function formatRefundAccount(account: RefundAccount | null | undefined): string {
  if (!account) return 'Belum diisi pembeli';
  const bank = (account.bank?.trim() || 'Bank').toUpperCase();
  const name = account.account_name?.trim();
  const base = `${bank} ${maskAccountNumber(account.account_number)}`;
  return name ? `${base} a.n. ${name}` : base;
}

/**
 * Rekening tujuan refund dari pesanan. API mengirim field datar
 * (refund_account_bank / _number_masked / _name); objek bersarang
 * refund_account didukung sebagai cadangan.
 */
export function getRefundAccount(
  order: Pick<Order, 'refund_account' | 'refund_account_bank' | 'refund_account_number_masked' | 'refund_account_name'>,
): RefundAccount | null {
  if (order.refund_account) return order.refund_account;
  if (order.refund_account_bank || order.refund_account_number_masked || order.refund_account_name) {
    return {
      bank: order.refund_account_bank ?? '',
      account_number: order.refund_account_number_masked ?? '',
      account_name: order.refund_account_name ?? '',
    };
  }
  return null;
}

/**
 * Pesanan bisa di-refund admin bila sudah lunas (paid/processing) tetapi
 * belum dikirim, dan refund belum selesai/sedang diproses. Status pending
 * berarti data pembeli sudah siap diproses; failed boleh dicoba lagi.
 */
export function canRefund(order: Pick<Order, 'status' | 'refund_status'>): boolean {
  if (order.status !== 'paid' && order.status !== 'processing') return false;
  const refundStatus = order.refund_status ?? 'none';
  return refundStatus === 'none' || refundStatus === 'pending' || refundStatus === 'failed';
}

/** Status refund yang masih membuka aksi dari pembeli (isi data / pilih jalur). */
function buyerActionOpen(refundStatus: RefundStatus | string | null | undefined): boolean {
  return refundStatus === 'none' || refundStatus === 'pending' || refundStatus == null;
}

/**
 * Pembeli COD / Transfer Manual masih harus memilih tujuan refund
 * (transfer vs saldo toko).
 */
export function needsRefundChoice(
  order: Pick<Order, 'payment_method' | 'refund_status' | 'refund_method'>,
): boolean {
  return (
    buyerActionOpen(order.refund_status) &&
    (order.payment_method === 'cod' || order.payment_method === 'manual_transfer') &&
    !order.refund_method
  );
}

/**
 * Pembeli masih harus mengisi rekening tujuan: refund VA selalu butuh
 * rekening, refund COD / Transfer Manual hanya bila pembeli memilih
 * jalur transfer manual.
 */
export function needsRefundAccount(
  order: Pick<
    Order,
    | 'payment_method'
    | 'refund_status'
    | 'refund_method'
    | 'refund_account'
    | 'refund_account_bank'
    | 'refund_account_number_masked'
    | 'refund_account_name'
  >,
): boolean {
  if (!buyerActionOpen(order.refund_status) || getRefundAccount(order)) return false;
  if (order.payment_method === 'va') return true;
  return order.refund_method === 'manual_transfer';
}

/**
 * Aksi yang masih ditunggu dari pembeli pada pesanan lunas belum dikirim:
 * 'choice' (COD / Transfer Manual memilih jalur), 'account' (isi rekening
 * tujuan), atau null.
 * Mengisi data mengubah refund_status menjadi pending di server.
 */
export function buyerRefundAction(
  order: Pick<
    Order,
    | 'status'
    | 'payment_method'
    | 'refund_status'
    | 'refund_method'
    | 'refund_account'
    | 'refund_account_bank'
    | 'refund_account_number_masked'
    | 'refund_account_name'
  >,
): 'choice' | 'account' | null {
  if (order.status !== 'paid' && order.status !== 'processing') return null;
  if (needsRefundChoice(order)) return 'choice';
  if (needsRefundAccount(order)) return 'account';
  return null;
}

export interface RefundAccountFormValues {
  bank: string;
  account_number: string;
  account_name: string;
}

/**
 * Validasi form rekening tujuan di frontend (server tetap memvalidasi ulang).
 * Mengembalikan pesan error Bahasa Indonesia, atau null bila valid.
 */
export function validateRefundAccountForm(form: RefundAccountFormValues): string | null {
  if (!form.bank.trim()) return 'Nama bank wajib diisi.';
  const digits = form.account_number.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits)) return 'Nomor rekening hanya boleh berisi angka.';
  if (digits.length < 6 || digits.length > 20) {
    return 'Nomor rekening harus 6–20 digit.';
  }
  if (!form.account_name.trim()) return 'Nama pemilik rekening wajib diisi.';
  return null;
}

/** Payload POST /orders/{id}/refund-account dari nilai form (sudah divalidasi). */
export function buildRefundAccountPayload(form: RefundAccountFormValues): RefundAccountFormValues {
  return {
    bank: form.bank.trim(),
    account_number: form.account_number.replace(/[\s-]/g, ''),
    account_name: form.account_name.trim(),
  };
}

export interface StoreCreditPreview {
  /** Saldo yang akan dipakai: tidak pernah melebihi saldo maupun total tagihan. */
  applied: number;
  /** Sisa yang masih harus dibayar lewat metode bayar terpilih. */
  remaining: number;
  /** True bila saldo menutup seluruh tagihan (tidak perlu bayar via gateway). */
  fullyCovered: boolean;
}

/**
 * Preview pemakaian saldo toko. Saldo berasal dari server (GET /wallet);
 * total akhir yang mengikat tetap total_amount pada pesanan yang dibuat
 * server saat checkout — pola yang sama dengan estimasi biaya layanan.
 */
export function computeStoreCreditPreview(balance: number, total: number): StoreCreditPreview {
  const safeBalance = Number.isFinite(balance) ? Math.max(0, balance) : 0;
  const safeTotal = Number.isFinite(total) ? Math.max(0, total) : 0;
  const applied = Math.min(safeBalance, safeTotal);
  const remaining = safeTotal - applied;
  return { applied, remaining, fullyCovered: applied > 0 && remaining === 0 };
}

interface RawWalletTransaction {
  id?: number;
  type?: string;
  amount?: number;
  description?: string | null;
  balance_after?: number | null;
  order_number?: string | null;
  order?: { id?: number; order_number?: string | null } | null;
  created_at?: string | null;
}

function normalizeTransaction(raw: RawWalletTransaction): WalletTransaction {
  const amount = Number.isFinite(raw.amount) ? (raw.amount as number) : 0;
  // Tipe mutasi server: credit/refund = saldo masuk, debit/checkout = saldo
  // terpakai. Nominal server bertanda; tanda dipakai sebagai cadangan.
  const type =
    raw.type === 'credit' || raw.type === 'refund'
      ? 'credit'
      : raw.type === 'debit' || raw.type === 'checkout'
        ? 'debit'
        : amount < 0
          ? 'debit'
          : 'credit';
  return {
    id: raw.id ?? 0,
    type,
    amount: Math.abs(amount),
    description: raw.description?.trim() || (type === 'credit' ? 'Saldo masuk' : 'Saldo terpakai'),
    balance_after: raw.balance_after ?? null,
    order_number: raw.order?.order_number ?? raw.order_number ?? null,
    created_at: raw.created_at ?? '',
  };
}

/**
 * Normalisasi respons GET /wallet yang bentuk paginasinya bisa berbeda:
 * transactions sebagai array polos, objek { data: [...] }, atau paginator
 * Laravel penuh di dalam data. Pagination diambil dari meta bila tersedia.
 */
export function normalizeWalletResponse(
  data: unknown,
  metaPagination?: PaginationMeta | null,
): { wallet: Wallet; pagination: PaginationMeta | null } {
  const root = (data ?? {}) as Record<string, unknown>;
  // Server menamai saldo `store_credit_balance`; `balance` didukung sebagai cadangan.
  const rawBalance = root.store_credit_balance ?? root.balance;
  const balance = Number.isFinite(rawBalance) ? (rawBalance as number) : 0;

  let rawTransactions: RawWalletTransaction[] = [];
  let pagination: PaginationMeta | null = metaPagination ?? null;

  const tx = root.transactions;
  if (Array.isArray(tx)) {
    rawTransactions = tx as RawWalletTransaction[];
  } else if (tx && typeof tx === 'object') {
    const paginator = tx as Record<string, unknown>;
    if (Array.isArray(paginator.data)) {
      rawTransactions = paginator.data as RawWalletTransaction[];
      if (!pagination && Number.isFinite(paginator.current_page)) {
        pagination = {
          current_page: Number(paginator.current_page),
          last_page: Number(paginator.last_page ?? paginator.current_page),
          per_page: Number(paginator.per_page ?? rawTransactions.length),
          total: Number(paginator.total ?? rawTransactions.length),
          from: (paginator.from as number | null) ?? null,
          to: (paginator.to as number | null) ?? null,
        };
      }
    }
  }

  return {
    wallet: { balance, transactions: rawTransactions.map(normalizeTransaction) },
    pagination,
  };
}

/** Label metode bayar pesanan untuk teks penjelasan refund. */
export function paymentMethodLabel(method: PaymentMethod | string): string {
  switch (method) {
    case 'qris':
      return 'QRIS';
    case 'va':
      return 'Virtual Account';
    case 'cod':
      return 'COD (Bayar di Tempat)';
    case 'manual_transfer':
      return 'Transfer Manual';
    case 'store_credit':
      return 'Saldo Toko';
    default:
      return String(method).toUpperCase();
  }
}
