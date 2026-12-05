import { describe, expect, it } from 'vitest';
import {
  canUploadProof,
  enabledPaymentMethods,
  getManualProofMeta,
  manualAmountDue,
  needsManualVerification,
  paymentMethodLabel,
  validateProofFile,
} from './manualPayment';

describe('getManualProofMeta', () => {
  it('memberi label Bahasa Indonesia untuk setiap status bukti', () => {
    expect(getManualProofMeta('none').label).toBe('Belum Upload Bukti');
    expect(getManualProofMeta('pending').label).toBe('Menunggu Verifikasi');
    expect(getManualProofMeta('rejected').label).toBe('Bukti Ditolak');
    expect(getManualProofMeta('verified').label).toBe('Bukti Terverifikasi');
  });

  it('tone mengikuti urgensi status', () => {
    expect(getManualProofMeta('none').tone).toBe('neutral');
    expect(getManualProofMeta('pending').tone).toBe('warning');
    expect(getManualProofMeta('rejected').tone).toBe('danger');
    expect(getManualProofMeta('verified').tone).toBe('success');
  });

  it('status kosong dianggap belum upload, status tak dikenal tampil apa adanya', () => {
    expect(getManualProofMeta(null).label).toBe('Belum Upload Bukti');
    expect(getManualProofMeta(undefined).label).toBe('Belum Upload Bukti');
    expect(getManualProofMeta('status_baru')).toEqual({ label: 'status_baru', tone: 'neutral' });
  });
});

describe('enabledPaymentMethods', () => {
  it('mengembalikan metode aktif terurut [qris, va, manual_transfer, cod]', () => {
    expect(
      enabledPaymentMethods({ qris: true, va: true, manual_transfer: true, cod: true }),
    ).toEqual(['qris', 'va', 'manual_transfer', 'cod']);
    expect(
      enabledPaymentMethods({ qris: false, va: false, manual_transfer: true, cod: true }),
    ).toEqual(['manual_transfer', 'cod']);
    expect(
      enabledPaymentMethods({ qris: true, va: false, manual_transfer: false, cod: false }),
    ).toEqual(['qris']);
  });

  it('semua nonaktif / input kosong menghasilkan daftar kosong', () => {
    expect(
      enabledPaymentMethods({ qris: false, va: false, manual_transfer: false, cod: false }),
    ).toEqual([]);
    expect(enabledPaymentMethods(null)).toEqual([]);
    expect(enabledPaymentMethods(undefined)).toEqual([]);
  });
});

describe('canUploadProof', () => {
  const base = { payment_method: 'manual_transfer', status: 'pending_payment', manual_proof_status: 'none' } as const;

  it('pembeli Transfer Manual yang belum bayar boleh upload/ganti bukti', () => {
    expect(canUploadProof(base)).toBe(true);
    expect(canUploadProof({ ...base, manual_proof_status: 'pending' })).toBe(true);
    expect(canUploadProof({ ...base, manual_proof_status: 'rejected' })).toBe(true);
    expect(canUploadProof({ ...base, manual_proof_status: undefined })).toBe(true);
  });

  it('bukti terverifikasi, sudah lunas, atau metode lain tidak boleh upload', () => {
    expect(canUploadProof({ ...base, manual_proof_status: 'verified' })).toBe(false);
    expect(canUploadProof({ ...base, status: 'paid' })).toBe(false);
    expect(canUploadProof({ ...base, status: 'pending_approval' })).toBe(false);
    expect(canUploadProof({ ...base, payment_method: 'qris' })).toBe(false);
    expect(canUploadProof({ ...base, payment_method: 'cod' })).toBe(false);
  });
});

describe('needsManualVerification', () => {
  const base = { payment_method: 'manual_transfer', status: 'pending_payment', manual_proof_status: 'pending' } as const;

  it('bukti pending pada pesanan Transfer Manual menunggu admin', () => {
    expect(needsManualVerification(base)).toBe(true);
  });

  it('status bukti lain / metode lain / sudah lunas tidak menunggu admin', () => {
    expect(needsManualVerification({ ...base, manual_proof_status: 'none' })).toBe(false);
    expect(needsManualVerification({ ...base, manual_proof_status: 'rejected' })).toBe(false);
    expect(needsManualVerification({ ...base, manual_proof_status: 'verified' })).toBe(false);
    expect(needsManualVerification({ ...base, manual_proof_status: undefined })).toBe(false);
    expect(needsManualVerification({ ...base, status: 'paid' })).toBe(false);
    expect(needsManualVerification({ ...base, payment_method: 'va' })).toBe(false);
  });
});

describe('paymentMethodLabel', () => {
  it('menerjemahkan semua metode bayar termasuk Transfer Manual', () => {
    expect(paymentMethodLabel('qris')).toBe('QRIS');
    expect(paymentMethodLabel('va')).toBe('Virtual Account');
    expect(paymentMethodLabel('manual_transfer')).toBe('Transfer Manual');
    expect(paymentMethodLabel('cod')).toBe('COD (Bayar di Tempat)');
    expect(paymentMethodLabel('store_credit')).toBe('Saldo Toko');
    expect(paymentMethodLabel('metode_baru')).toBe('METODE_BARU');
  });
});

describe('manualAmountDue', () => {
  it('total dikurangi saldo toko yang dipakai', () => {
    expect(manualAmountDue({ total_amount: 150000, store_credit_used: 0 })).toBe(150000);
    expect(manualAmountDue({ total_amount: 150000, store_credit_used: 50000 })).toBe(100000);
    expect(manualAmountDue({ total_amount: 150000 })).toBe(150000);
  });

  it('tidak pernah negatif', () => {
    expect(manualAmountDue({ total_amount: 100000, store_credit_used: 150000 })).toBe(0);
  });
});

describe('validateProofFile', () => {
  it('gambar JPG/PNG/WebP di bawah 2 MB lolos', () => {
    expect(validateProofFile({ name: 'bukti.jpg', type: 'image/jpeg', size: 500_000 })).toBeNull();
    expect(validateProofFile({ name: 'bukti.png', type: 'image/png', size: 2 * 1024 * 1024 })).toBeNull();
    expect(validateProofFile({ name: 'bukti.webp', type: 'image/webp', size: 1000 })).toBeNull();
  });

  it('menolak tipe non-gambar dan berkas di atas 2 MB', () => {
    expect(validateProofFile({ name: 'bukti.pdf', type: 'application/pdf', size: 1000 })).toContain('JPG/PNG/WebP');
    expect(validateProofFile({ name: 'bukti.jpg', type: 'image/jpeg', size: 2 * 1024 * 1024 + 1 })).toContain('2 MB');
  });
});
