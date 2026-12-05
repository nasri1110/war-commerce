import type { ManualProofStatus, Order, PaymentMethod, PaymentMethodsResponse } from '@/types/api';

export type ManualProofTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/** Metode bayar yang bisa dipilih pembeli di checkout (store_credit bukan metode pilihan). */
export type CheckoutPaymentMethod = 'qris' | 'va' | 'manual_transfer' | 'cod';

/** Urutan tampil metode bayar di checkout. */
export const CHECKOUT_METHOD_ORDER: CheckoutPaymentMethod[] = ['qris', 'va', 'manual_transfer', 'cod'];

const MANUAL_PROOF_META: Record<ManualProofStatus, { label: string; tone: ManualProofTone }> = {
  none: { label: 'Belum Upload Bukti', tone: 'neutral' },
  pending: { label: 'Menunggu Verifikasi', tone: 'warning' },
  rejected: { label: 'Bukti Ditolak', tone: 'danger' },
  verified: { label: 'Bukti Terverifikasi', tone: 'success' },
};

/** Label + tone badge status bukti transfer. Status kosong dianggap belum upload. */
export function getManualProofMeta(
  status: ManualProofStatus | string | null | undefined,
): { label: string; tone: ManualProofTone } {
  if (!status) return MANUAL_PROOF_META.none;
  return MANUAL_PROOF_META[status as ManualProofStatus] ?? { label: String(status), tone: 'neutral' };
}

/**
 * Daftar metode bayar aktif dari respons GET /payment-methods, terurut
 * [qris, va, manual_transfer, cod]. Input kosong menghasilkan daftar kosong.
 */
export function enabledPaymentMethods(
  methods: PaymentMethodsResponse['methods'] | null | undefined,
): CheckoutPaymentMethod[] {
  if (!methods) return [];
  return CHECKOUT_METHOD_ORDER.filter((method) => Boolean(methods[method]));
}

/** Pembeli boleh mengunggah/mengganti bukti selama pesanan Transfer Manual belum lunas & belum terverifikasi. */
export function canUploadProof(
  order: Pick<Order, 'payment_method' | 'status' | 'manual_proof_status'>,
): boolean {
  return (
    order.payment_method === 'manual_transfer' &&
    order.status === 'pending_payment' &&
    (order.manual_proof_status ?? 'none') !== 'verified'
  );
}

/** Pesanan Transfer Manual yang menunggu keputusan admin (bukti sudah diunggah). */
export function needsManualVerification(
  order: Pick<Order, 'payment_method' | 'status' | 'manual_proof_status'>,
): boolean {
  return (
    order.payment_method === 'manual_transfer' &&
    order.status === 'pending_payment' &&
    order.manual_proof_status === 'pending'
  );
}

/** Label Bahasa Indonesia untuk metode bayar pesanan. */
export function paymentMethodLabel(method: PaymentMethod | string): string {
  switch (method) {
    case 'qris':
      return 'QRIS';
    case 'va':
      return 'Virtual Account';
    case 'manual_transfer':
      return 'Transfer Manual';
    case 'cod':
      return 'COD (Bayar di Tempat)';
    case 'store_credit':
      return 'Saldo Toko';
    default:
      return String(method).toUpperCase();
  }
}

/**
 * Nominal persis yang harus ditransfer pembeli untuk Transfer Manual:
 * total pesanan dikurangi saldo toko yang sudah dipakai. Nilai negatif
 * (data tidak konsisten) dipotong menjadi 0.
 */
export function manualAmountDue(order: Pick<Order, 'total_amount' | 'store_credit_used'>): number {
  const total = Number.isFinite(order.total_amount) ? order.total_amount : 0;
  const credit = Number.isFinite(order.store_credit_used) ? (order.store_credit_used as number) : 0;
  return Math.max(0, total - credit);
}

export const PROOF_MAX_BYTES = 2 * 1024 * 1024;
export const PROOF_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Validasi berkas bukti transfer di frontend (server tetap memvalidasi ulang).
 * Mengembalikan pesan error Bahasa Indonesia, atau null bila valid.
 */
export function validateProofFile(file: { name: string; type: string; size: number }): string | null {
  if (!PROOF_ALLOWED_TYPES.includes(file.type)) {
    return `"${file.name}" bukan gambar JPG/PNG/WebP yang didukung.`;
  }
  if (file.size > PROOF_MAX_BYTES) {
    return `"${file.name}" melebihi batas 2 MB.`;
  }
  return null;
}
