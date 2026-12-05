import { describe, expect, it } from 'vitest';
import {
  canPrintShippingLabel,
  formatWeightGram,
  LABEL_SIZES,
  MAX_BATCH_LABELS,
  parseLabelIdsParam,
} from './shippingLabel';

describe('canPrintShippingLabel', () => {
  it('mengizinkan status lunas/diproses/dikirim/selesai', () => {
    expect(canPrintShippingLabel('paid')).toBe(true);
    expect(canPrintShippingLabel('processing')).toBe(true);
    expect(canPrintShippingLabel('shipped')).toBe(true);
    expect(canPrintShippingLabel('completed')).toBe(true);
  });

  it('menolak status belum lunas dan status mati', () => {
    expect(canPrintShippingLabel('pending_payment')).toBe(false);
    expect(canPrintShippingLabel('pending_approval')).toBe(false);
    expect(canPrintShippingLabel('cancelled')).toBe(false);
    expect(canPrintShippingLabel('expired')).toBe(false);
    expect(canPrintShippingLabel('rejected')).toBe(false);
    expect(canPrintShippingLabel('status-asing')).toBe(false);
  });
});

describe('parseLabelIdsParam', () => {
  it('memparse daftar id yang valid', () => {
    expect(parseLabelIdsParam('1,2,3')).toEqual([1, 2, 3]);
    expect(parseLabelIdsParam(' 4 , 5 ')).toEqual([4, 5]);
  });

  it('membuang duplikat, nilai tidak valid, dan kosong', () => {
    expect(parseLabelIdsParam('1,1,abc,0,-2,3.5,2')).toEqual([1, 2]);
    expect(parseLabelIdsParam('')).toEqual([]);
    expect(parseLabelIdsParam(null)).toEqual([]);
    expect(parseLabelIdsParam(undefined)).toEqual([]);
  });

  it('membatasi jumlah id sesuai batas batch', () => {
    const many = Array.from({ length: 80 }, (_, i) => i + 1).join(',');
    expect(parseLabelIdsParam(many)).toHaveLength(MAX_BATCH_LABELS);
  });
});

describe('formatWeightGram', () => {
  it('memformat berat dengan pemisah ribuan id-ID', () => {
    expect(formatWeightGram(600)).toBe('600 gram');
    expect(formatWeightGram(1200)).toBe('1.200 gram');
    expect(formatWeightGram(0)).toBe('0 gram');
  });

  it('menangani nilai tidak valid', () => {
    expect(formatWeightGram(Number.NaN)).toBe('0 gram');
    expect(formatWeightGram(-50)).toBe('0 gram');
  });
});

describe('LABEL_SIZES', () => {
  it('menyediakan ukuran A6 dan thermal 100x150', () => {
    expect(LABEL_SIZES.a6).toMatchObject({ widthMm: 105, heightMm: 148 });
    expect(LABEL_SIZES.thermal).toMatchObject({ widthMm: 100, heightMm: 150 });
  });
});
