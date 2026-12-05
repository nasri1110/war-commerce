import { formatRupiah } from './format';
import type { Coupon } from '@/types/api';

export type CouponStatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/**
 * Status tampilan kupon untuk panel admin. Murni untuk label/badge —
 * kelayakan pemakaian tetap diputuskan server saat preview/checkout.
 */
export function getCouponStatus(
  coupon: Pick<Coupon, 'is_active' | 'starts_at' | 'expires_at' | 'quota' | 'used_count'>,
  now: number = Date.now(),
): { label: string; tone: CouponStatusTone } {
  if (!coupon.is_active) return { label: 'Nonaktif', tone: 'neutral' };
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < now) {
    return { label: 'Kedaluwarsa', tone: 'danger' };
  }
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) {
    return { label: 'Belum Mulai', tone: 'info' };
  }
  if (coupon.quota !== null && coupon.used_count >= coupon.quota) {
    return { label: 'Kuota Habis', tone: 'warning' };
  }
  return { label: 'Aktif', tone: 'success' };
}

export function formatCouponValue(
  coupon: Pick<Coupon, 'type' | 'value' | 'max_discount'>,
): string {
  if (coupon.type === 'percent') {
    return `${coupon.value}%${coupon.max_discount !== null ? ` (maks ${formatRupiah(coupon.max_discount)})` : ''}`;
  }
  return formatRupiah(coupon.value);
}

export interface CouponFormValues {
  code: string;
  type: 'percent' | 'fixed';
  value: string;
  min_purchase: string;
  max_discount: string;
  quota: string;
  per_user_limit: string;
  starts_at: string;
  expires_at: string;
  is_active: boolean;
  applies_to: 'all' | 'regular_only';
}

/**
 * Ubah nilai form admin menjadi payload API: string kosong pada field
 * opsional menjadi null (tanpa batas), tanggal lokal menjadi ISO UTC.
 * max_discount hanya dikirim untuk kupon persen.
 */
export function buildCouponPayload(form: CouponFormValues) {
  const optionalInt = (raw: string): number | null => (raw.trim() === '' ? null : Number(raw));

  return {
    code: form.code.trim().toUpperCase(),
    type: form.type,
    value: Number(form.value),
    min_purchase: form.min_purchase.trim() === '' ? 0 : Number(form.min_purchase),
    max_discount: form.type === 'percent' ? optionalInt(form.max_discount) : null,
    quota: optionalInt(form.quota),
    per_user_limit: optionalInt(form.per_user_limit),
    starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
    expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : null,
    is_active: form.is_active,
    applies_to: form.applies_to,
  };
}
