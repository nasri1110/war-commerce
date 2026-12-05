import { describe, expect, it } from 'vitest';
import { buildCouponPayload, formatCouponValue, getCouponStatus, type CouponFormValues } from './coupon';

const NOW = new Date('2026-12-05T12:00:00.000Z').getTime();

describe('getCouponStatus', () => {
  const base = { is_active: true, starts_at: null, expires_at: null, quota: null, used_count: 0 };

  it('kupon aktif tanpa batas tampil Aktif', () => {
    expect(getCouponStatus(base, NOW)).toEqual({ label: 'Aktif', tone: 'success' });
  });

  it('kupon nonaktif tampil Nonaktif walau periodenya berlaku', () => {
    expect(getCouponStatus({ ...base, is_active: false }, NOW).label).toBe('Nonaktif');
  });

  it('kupon lewat expires_at tampil Kedaluwarsa', () => {
    expect(getCouponStatus({ ...base, expires_at: '2026-12-05T11:59:59.000Z' }, NOW).label).toBe('Kedaluwarsa');
  });

  it('kupon belum starts_at tampil Belum Mulai', () => {
    expect(getCouponStatus({ ...base, starts_at: '2026-12-06T00:00:00.000Z' }, NOW).label).toBe('Belum Mulai');
  });

  it('kuota terpakai penuh tampil Kuota Habis', () => {
    expect(getCouponStatus({ ...base, quota: 3, used_count: 3 }, NOW).label).toBe('Kuota Habis');
    expect(getCouponStatus({ ...base, quota: 3, used_count: 2 }, NOW).label).toBe('Aktif');
  });
});

describe('formatCouponValue', () => {
  it('persen dengan cap menampilkan batas maksimum', () => {
    expect(formatCouponValue({ type: 'percent', value: 10, max_discount: 15000 })).toContain('10%');
    expect(formatCouponValue({ type: 'percent', value: 10, max_discount: 15000 })).toContain('15.000');
  });

  it('persen tanpa cap dan nominal diformat sebagai rupiah', () => {
    expect(formatCouponValue({ type: 'percent', value: 25, max_discount: null })).toBe('25%');
    expect(formatCouponValue({ type: 'fixed', value: 20000, max_discount: null })).toContain('20.000');
  });
});

describe('buildCouponPayload', () => {
  const form: CouponFormValues = {
    code: ' hemat10 ',
    type: 'percent',
    value: '10',
    min_purchase: '100000',
    max_discount: '15000',
    quota: '',
    per_user_limit: '1',
    starts_at: '',
    expires_at: '',
    is_active: true,
    applies_to: 'regular_only',
  };

  it('menormalisasi kode dan mengubah string kosong menjadi null', () => {
    const payload = buildCouponPayload(form);
    expect(payload.code).toBe('HEMAT10');
    expect(payload.value).toBe(10);
    expect(payload.min_purchase).toBe(100000);
    expect(payload.max_discount).toBe(15000);
    expect(payload.quota).toBeNull();
    expect(payload.per_user_limit).toBe(1);
    expect(payload.starts_at).toBeNull();
    expect(payload.expires_at).toBeNull();
    expect(payload.applies_to).toBe('regular_only');
  });

  it('max_discount selalu null untuk kupon nominal', () => {
    const payload = buildCouponPayload({ ...form, type: 'fixed', value: '20000', max_discount: '9999' });
    expect(payload.max_discount).toBeNull();
    expect(payload.value).toBe(20000);
  });

  it('min_purchase kosong menjadi 0 dan tanggal lokal menjadi ISO', () => {
    const payload = buildCouponPayload({ ...form, min_purchase: '', starts_at: '2026-12-05T10:00' });
    expect(payload.min_purchase).toBe(0);
    expect(payload.starts_at).toContain('2026-12-05T');
  });
});
