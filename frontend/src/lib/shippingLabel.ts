import type { OrderStatus } from '@/types/api';

/**
 * Status pesanan yang boleh dicetak label kirimnya. Harus selaras
 * dengan ShippingLabelService::ELIGIBLE_STATUSES di backend — server
 * tetap menjadi penentu akhir (422 LABEL_NOT_AVAILABLE).
 */
export const LABEL_ELIGIBLE_STATUSES: readonly OrderStatus[] = [
  'paid',
  'processing',
  'shipped',
  'completed',
];

export function canPrintShippingLabel(status: OrderStatus | string): boolean {
  return (LABEL_ELIGIBLE_STATUSES as readonly string[]).includes(status);
}

export type LabelSizeId = 'a6' | 'thermal';

export interface LabelSize {
  id: LabelSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
}

/** Ukuran kertas label: A6 untuk printer biasa, thermal untuk printer label. */
export const LABEL_SIZES: Record<LabelSizeId, LabelSize> = {
  a6: { id: 'a6', label: 'A6 (105 × 148 mm)', widthMm: 105, heightMm: 148 },
  thermal: { id: 'thermal', label: 'Thermal (100 × 150 mm)', widthMm: 100, heightMm: 150 },
};

export const DEFAULT_LABEL_SIZE: LabelSizeId = 'a6';

/** Batas batch label per permintaan, selaras dengan validasi backend. */
export const MAX_BATCH_LABELS = 50;

/**
 * Parse parameter `ids` halaman cetak batch ("1,2,3") menjadi daftar id
 * pesanan yang bersih: hanya bilangan bulat positif, tanpa duplikat,
 * urutan dipertahankan, maksimal MAX_BATCH_LABELS.
 */
export function parseLabelIdsParam(param: string | null | undefined): number[] {
  if (!param) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const part of param.split(',')) {
    const id = Number(part.trim());
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= MAX_BATCH_LABELS) break;
  }
  return ids;
}

/** "1.200 gram" — pemisah ribuan Bahasa Indonesia. */
export function formatWeightGram(gram: number): string {
  const safe = Number.isFinite(gram) ? Math.max(0, Math.round(gram)) : 0;
  return `${safe.toLocaleString('id-ID')} gram`;
}
