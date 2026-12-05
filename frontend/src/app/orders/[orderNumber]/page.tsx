'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, ImagePlus, Landmark, RefreshCw, Upload } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import {
  canUploadProof,
  getManualProofMeta,
  manualAmountDue,
  paymentMethodLabel,
  validateProofFile,
} from '@/lib/manualPayment';
import { Badge } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { CountdownTimer } from '@/components/CountdownTimer';
import { StatusBadge } from '@/components/StatusBadge';
import { RefundBadge } from '@/components/RefundBadge';
import { RefundPanel } from '@/components/RefundPanel';
import { OrderTimeline } from '@/components/OrderTimeline';
import { ReviewForm } from '@/components/ReviewForm';
import type { Order, PaymentMethodsResponse, Review } from '@/types/api';

export default function OrderDetailPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = use(params);
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [serverTime, setServerTime] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [myReviews, setMyReviews] = useState<Record<number, Review>>({});
  const [error, setError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingRef = useRef(false);
  // Transfer Manual: rekening toko dari GET /payment-methods + unggah bukti.
  const [manualBank, setManualBank] = useState<PaymentMethodsResponse['manual_bank'] | null>(null);
  const [manualCopied, setManualCopied] = useState<string | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [proofUploading, setProofUploading] = useState(false);
  const proofInputRef = useRef<HTMLInputElement>(null);
  const manualCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadOrder = useCallback(async () => {
    // Cegah request tumpang-tindih dari polling: respons lama tidak boleh menimpa yang baru.
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const res = await apiFetch<Order>(`/orders/${orderNumber}`);
      setOrder(res.data);
      setServerTime(res.meta.server_time);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat pesanan.');
    } finally {
      loadingRef.current = false;
    }
  }, [orderNumber]);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadOrder();
  }, [user, isLoading, router, loadOrder]);

  useEffect(() => {
    // Polling juga saat menunggu persetujuan admin: begitu di-approve,
    // instruksi pembayaran harus langsung muncul tanpa refresh manual.
    // Polling yang sama berlaku selama refund menunggu/diproses agar
    // status pengembalian dana selalu segar.
    const refundInProgress =
      order?.refund_status === 'pending' || order?.refund_status === 'processing';
    if (
      !order ||
      (order.status !== 'pending_payment' && order.status !== 'pending_approval' && !refundInProgress)
    )
      return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadOrder();
      }
    }, 5000);
    return () => clearInterval(id);
  }, [order, loadOrder]);

  // Ulasan saya untuk item pesanan ini (hanya relevan setelah dikirim).
  const refreshMyReviews = useCallback(async () => {
    if (!order) return;
    const ids = order.items.map((item) => item.id).join(',');
    if (!ids) return;
    try {
      const res = await apiFetch<{ data: Review[] }>(`/reviews/mine?order_item_ids=${ids}&per_page=100`);
      const map: Record<number, Review> = {};
      for (const review of res.data.data ?? []) map[review.order_item_id] = review;
      setMyReviews(map);
    } catch {
      // Gagal memuat ulasan lama tidak boleh menghalangi halaman pesanan.
    }
  }, [order]);

  useEffect(() => {
    if (order && (order.status === 'shipped' || order.status === 'completed')) {
      refreshMyReviews();
    }
  }, [order, refreshMyReviews]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (manualCopyTimerRef.current) clearTimeout(manualCopyTimerRef.current);
    };
  }, []);

  // Rekening tujuan Transfer Manual dimuat saat pesanan memang memakai
  // metode itu; kegagalan muat hanya menyembunyikan info rekening.
  useEffect(() => {
    if (order?.payment_method !== 'manual_transfer') return;
    let cancelled = false;
    apiFetch<PaymentMethodsResponse>('/payment-methods')
      .then((res) => {
        if (!cancelled) setManualBank(res.data.manual_bank);
      })
      .catch(() => {
        if (!cancelled) setManualBank(null);
      });
    return () => {
      cancelled = true;
    };
  }, [order?.payment_method]);

  // Pratinjau lokal bukti: URL objek dibebaskan saat berkas berganti/dibuang.
  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    };
  }, [proofPreviewUrl]);

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard bisa ditolak browser (izin/konteks tidak aman): beri tahu pengguna.
      setError('Gagal menyalin nomor. Salin manual nomor yang tertera.');
    }
  };

  const handleCopyManual = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setManualCopied(key);
      if (manualCopyTimerRef.current) clearTimeout(manualCopyTimerRef.current);
      manualCopyTimerRef.current = setTimeout(() => setManualCopied(null), 2000);
    } catch {
      setError('Gagal menyalin. Salin manual teks yang tertera.');
    }
  };

  const handleProofFileChange = (file: File | null) => {
    setProofError(null);
    if (!file) {
      setProofFile(null);
      setProofPreviewUrl(null);
      return;
    }
    const fileError = validateProofFile(file);
    if (fileError) {
      setProofError(fileError);
      setProofFile(null);
      setProofPreviewUrl(null);
      if (proofInputRef.current) proofInputRef.current.value = '';
      return;
    }
    setProofFile(file);
    setProofPreviewUrl(URL.createObjectURL(file));
  };

  const handleUploadProof = async () => {
    if (!proofFile || proofUploading) return;
    setProofUploading(true);
    setProofError(null);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('proof', proofFile);
      const res = await apiFetch<Order>(`/orders/${orderNumber}/payment-proof`, {
        method: 'POST',
        body: formData,
      });
      setOrder(res.data);
      setProofFile(null);
      setProofPreviewUrl(null);
      if (proofInputRef.current) proofInputRef.current.value = '';
    } catch (err) {
      setProofError(err instanceof ApiError ? err.message : 'Gagal mengunggah bukti transfer.');
    } finally {
      setProofUploading(false);
    }
  };

  const handleSimulatePay = async () => {
    setSimulating(true);
    setError(null);
    try {
      const res = await apiFetch<Order>(`/orders/${orderNumber}/simulate-pay`, { method: 'POST' });
      setOrder(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Simulasi gagal.');
    } finally {
      setSimulating(false);
    }
  };

  if (!order) {
    return <div className="rounded-md border border-neutral-200 bg-white p-6 text-sm text-neutral-500">{error || 'Memuat detail pesanan...'}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-neutral-200 bg-white p-6">
        <div>
          <p className="text-[11px] font-medium text-neutral-500">Nomor Pesanan</p>
          <h1 className="font-mono text-2xl font-bold text-neutral-950">{order.order_number}</h1>
          <p className="mt-1 text-xs text-neutral-500">Dibuat pada {formatDateTimeID(order.created_at)}</p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={order.status} />
            <RefundBadge status={order.refund_status} />
          </div>
          {order.status === 'pending_payment' && order.expires_at && (
            <CountdownTimer targetIso={order.expires_at} serverTimeIso={serverTime} label="Batas bayar" onExpire={loadOrder} />
          )}
        </div>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <OrderTimeline order={order} />

      {/* Pengembalian Dana (Refund) */}
      <RefundPanel
        order={order}
        onChanged={(updated) => {
          if (updated) {
            setOrder(updated);
          } else {
            loadOrder();
          }
        }}
      />

      {/* Menunggu Persetujuan Admin */}
      {order.status === 'pending_approval' && (
        <div className="rounded-md border border-violet-200 bg-violet-50 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-violet-950">Menunggu Persetujuan Admin</h2>
            <button
              type="button"
              onClick={loadOrder}
              className="inline-flex items-center gap-1.5 rounded border border-violet-300 bg-white px-3 py-1.5 text-xs font-medium text-violet-800 hover:border-violet-500"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Cek Status
            </button>
          </div>
          <p className="text-sm text-violet-900">
            Pesanan Anda sudah masuk antrean persetujuan rilis ini
            {order.approval_queue_position ? (
              <>
                {' '}di posisi <strong>#{order.approval_queue_position}</strong>
              </>
            ) : null}
            . Anda belum perlu membayar — instruksi pembayaran dan batas waktu bayar akan muncul di halaman ini
            setelah admin menyetujui pesanan Anda. Halaman ini memperbarui status secara otomatis.
          </p>
        </div>
      )}

      {/* Payment Instruction */}
      {order.status === 'pending_payment' && (order.payment || order.payment_method === 'manual_transfer') && (
        <div className="rounded-md border border-neutral-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3">
            <h2 className="text-base font-semibold text-neutral-950">
              Instruksi Pembayaran ({paymentMethodLabel(order.payment_method)})
            </h2>
            <button
              type="button"
              onClick={loadOrder}
              className="inline-flex items-center gap-1.5 rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-900"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Cek Status
            </button>
          </div>

          {order.payment_method === 'qris' && order.payment && (
            <div className="flex flex-col items-center gap-4 rounded border border-neutral-200 bg-stone-50 p-6 text-center">
              <div className="rounded border border-neutral-200 bg-white p-4">
                {order.payment.qris_url ? (
                  <Image src={order.payment.qris_url} alt="QRIS Payment" width={192} height={192} unoptimized />
                ) : (
                  <QRCodeSVG value={order.payment.qris_string || order.order_number} size={192} />
                )}
              </div>
              <div>
                <p className="text-sm font-medium text-neutral-800">Pindai kode QRIS melalui aplikasi e-wallet atau m-banking Anda</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-neutral-950">{formatRupiah(order.total_amount)}</p>
              </div>
            </div>
          )}

          {order.payment_method === 'va' && order.payment && (
            <div className="rounded border border-neutral-200 bg-stone-50 p-5 space-y-3">
              <div className="text-xs font-medium text-neutral-500">
                Virtual Account {(order.payment.bank_code || '').toUpperCase()}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono text-2xl font-bold tracking-wider text-neutral-950">
                  {order.payment.va_number}
                </span>
                {order.payment.va_number && (
                  <button
                    type="button"
                    onClick={() => handleCopy(order.payment!.va_number!)}
                    className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 hover:border-neutral-900"
                  >
                    <Copy className="h-3.5 w-3.5" /> {copied ? 'Tersalin' : 'Salin Nomor'}
                  </button>
                )}
              </div>
              <p className="text-sm text-neutral-600 tabular-nums">
                Nominal Transfer: <strong className="text-neutral-950">{formatRupiah(order.total_amount)}</strong>
              </p>
            </div>
          )}

          {order.payment_method === 'manual_transfer' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={getManualProofMeta(order.manual_proof_status).tone}>
                  {getManualProofMeta(order.manual_proof_status).label}
                </Badge>
                {order.manual_proof_uploaded_at && (
                  <span className="text-xs text-neutral-500">
                    Bukti diunggah {formatDateTimeID(order.manual_proof_uploaded_at)}
                  </span>
                )}
              </div>

              {order.manual_proof_status === 'rejected' && (
                <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  Bukti transfer Anda ditolak admin
                  {order.manual_proof_rejection_reason ? (
                    <>
                      : <strong>{order.manual_proof_rejection_reason}</strong>
                    </>
                  ) : (
                    '.'
                  )}{' '}
                  Periksa kembali transfer Anda lalu unggah ulang bukti yang benar.
                </div>
              )}

              {order.manual_proof_status === 'verified' ? (
                <div className="rounded border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                  Bukti transfer Anda sudah terverifikasi. Pesanan akan segera diproses.
                </div>
              ) : (
                <div className="rounded border border-neutral-200 bg-stone-50 p-5 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-neutral-950">
                    <Landmark className="h-4 w-4" /> Transfer ke Rekening Toko
                  </div>
                  {manualBank && (manualBank.bank_name || manualBank.account_number) ? (
                    <dl className="space-y-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-neutral-500">Bank</dt>
                        <dd className="font-semibold text-neutral-950">{manualBank.bank_name || '-'}</dd>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-neutral-500">Nomor Rekening</dt>
                        <dd className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold tracking-wider text-neutral-950">
                            {manualBank.account_number || '-'}
                          </span>
                          {manualBank.account_number && (
                            <button
                              type="button"
                              onClick={() => handleCopyManual(manualBank.account_number, 'account')}
                              className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:border-neutral-900"
                            >
                              <Copy className="h-3.5 w-3.5" /> {manualCopied === 'account' ? 'Tersalin' : 'Salin'}
                            </button>
                          )}
                        </dd>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-neutral-500">Atas Nama</dt>
                        <dd className="font-medium text-neutral-950">{manualBank.account_holder || '-'}</dd>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3">
                        <dt className="text-neutral-500">Nominal Transfer (persis)</dt>
                        <dd className="flex items-center gap-2">
                          <span className="text-lg font-bold tabular-nums text-neutral-950">
                            {formatRupiah(manualAmountDue(order))}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyManual(String(manualAmountDue(order)), 'amount')}
                            className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:border-neutral-900"
                          >
                            <Copy className="h-3.5 w-3.5" /> {manualCopied === 'amount' ? 'Tersalin' : 'Salin'}
                          </button>
                        </dd>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-neutral-500">Berita Transfer</dt>
                        <dd className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-neutral-950">{order.order_number}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyManual(order.order_number, 'note')}
                            className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:border-neutral-900"
                          >
                            <Copy className="h-3.5 w-3.5" /> {manualCopied === 'note' ? 'Tersalin' : 'Salin'}
                          </button>
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-sm text-neutral-600">
                      Info rekening toko belum tersedia. Hubungi admin toko untuk nomor rekening tujuan, lalu
                      transfer sebesar{' '}
                      <strong className="tabular-nums text-neutral-950">{formatRupiah(manualAmountDue(order))}</strong>{' '}
                      dengan berita <strong className="font-mono text-neutral-950">{order.order_number}</strong>.
                    </p>
                  )}
                </div>
              )}

              {order.manual_proof_url && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-neutral-500">Bukti yang sudah diunggah:</p>
                  <a href={order.manual_proof_url} target="_blank" rel="noopener noreferrer" className="block w-fit">
                    <Image
                      src={order.manual_proof_url}
                      alt="Bukti transfer"
                      width={240}
                      height={240}
                      unoptimized
                      className="max-h-60 w-auto rounded border border-neutral-200 object-contain"
                    />
                  </a>
                </div>
              )}

              {canUploadProof(order) && (
                <div className="space-y-3 rounded border border-neutral-200 bg-white p-4">
                  <p className="text-sm font-medium text-neutral-900">
                    {order.manual_proof_status === 'pending'
                      ? 'Bukti Anda sedang menunggu verifikasi admin. Anda masih bisa mengganti bukti bila salah unggah.'
                      : 'Sudah transfer? Unggah bukti pembayaran di sini (JPG/PNG/WebP, maks 2 MB).'}
                  </p>
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="Pilih gambar bukti transfer"
                    className="hidden"
                    onChange={(e) => handleProofFileChange(e.target.files?.[0] ?? null)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => proofInputRef.current?.click()}
                      disabled={proofUploading}
                      className="inline-flex items-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-800 hover:border-neutral-900 disabled:opacity-50"
                    >
                      <ImagePlus className="h-3.5 w-3.5" /> Pilih Gambar Bukti
                    </button>
                    {proofFile && <span className="text-xs text-neutral-500">{proofFile.name}</span>}
                  </div>
                  {proofPreviewUrl && (
                    <Image
                      src={proofPreviewUrl}
                      alt="Pratinjau bukti transfer"
                      width={240}
                      height={240}
                      unoptimized
                      className="max-h-60 w-auto rounded border border-neutral-200 object-contain"
                    />
                  )}
                  {proofError && <p className="text-xs font-medium text-red-700">{proofError}</p>}
                  <button
                    type="button"
                    onClick={handleUploadProof}
                    disabled={!proofFile || proofUploading}
                    className="inline-flex items-center gap-1.5 rounded bg-neutral-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-40"
                  >
                    <Upload className="h-3.5 w-3.5" /> {proofUploading ? 'Mengunggah...' : 'Kirim Bukti Transfer'}
                  </button>
                </div>
              )}
            </div>
          )}

          {order.payment?.gateway === 'mock' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-neutral-200 bg-stone-50 p-4">
              <div className="text-xs text-neutral-600">
                <strong className="text-neutral-900">Mode Sandbox:</strong> Gunakan tombol ini untuk mensimulasikan pelunasan instan.
              </div>
              <button
                type="button"
                disabled={simulating}
                onClick={handleSimulatePay}
                className="rounded bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
              >
                {simulating ? 'Memproses...' : 'Simulasikan Bayar Lunas'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Transfer Manual terverifikasi (setelah lunas) */}
      {order.payment_method === 'manual_transfer' &&
        order.manual_proof_status === 'verified' &&
        order.status !== 'pending_payment' && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-emerald-950">Pembayaran Transfer Manual</h2>
              <Badge tone="success">Bukti Terverifikasi</Badge>
            </div>
            <p className="text-sm text-emerald-900">
              Transfer sebesar{' '}
              <strong className="tabular-nums">{formatRupiah(manualAmountDue(order))}</strong> sudah
              terverifikasi admin
              {order.manual_proof_uploaded_at ? (
                <> (bukti diunggah {formatDateTimeID(order.manual_proof_uploaded_at)})</>
              ) : null}
              .
            </p>
            {order.manual_proof_url && (
              <a href={order.manual_proof_url} target="_blank" rel="noopener noreferrer" className="block w-fit">
                <Image
                  src={order.manual_proof_url}
                  alt="Bukti transfer terverifikasi"
                  width={200}
                  height={200}
                  unoptimized
                  className="max-h-48 w-auto rounded border border-emerald-200 object-contain"
                />
              </a>
            )}
          </div>
        )}

      {/* Shipping & Items */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
          <h3 className="text-xs font-semibold text-neutral-500">Pengiriman</h3>
          <div className="text-sm text-neutral-700">
            <div className="font-semibold text-neutral-950">{order.shipping_address_snapshot.recipient_name}</div>
            <div className="text-xs text-neutral-500">{order.shipping_address_snapshot.phone}</div>
            <div className="mt-1 text-xs text-neutral-600">
              {order.shipping_address_snapshot.full_address}, {order.shipping_address_snapshot.district},{' '}
              {order.shipping_address_snapshot.city}, {order.shipping_address_snapshot.province}{' '}
              {order.shipping_address_snapshot.postal_code}
            </div>
          </div>
          <div className="border-t border-neutral-100 pt-3 text-xs text-neutral-500 space-y-1">
            <div>
              Kurir: <strong className="uppercase text-neutral-900">{order.courier_code} {order.courier_service}</strong>
            </div>
            <div>
              Nomor Resi:{' '}
              <strong className="font-mono text-neutral-950">{order.tracking_number || 'Menunggu input Admin'}</strong>
            </div>
          </div>
        </div>

        <div className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
          <h3 className="text-xs font-semibold text-neutral-500">Rincian Item & Biaya</h3>
          <div className="space-y-2 border-b border-neutral-100 pb-3 text-sm">
            {order.items.map((item) => (
              <div key={item.id} className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-neutral-700">
                    {item.product_name_snapshot} ({item.variant_name_snapshot}) × {item.qty}
                  </span>
                  <span className="font-medium tabular-nums text-neutral-950">{formatRupiah(item.line_total)}</span>
                </div>
                {(order.status === 'shipped' || order.status === 'completed') && (
                  <ReviewForm
                    orderItemId={item.id}
                    productName={item.product_name_snapshot}
                    existingReview={myReviews[item.id] ?? null}
                    onChanged={refreshMyReviews}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1 text-sm tabular-nums">
            <div className="flex justify-between text-neutral-500">
              <span>Subtotal</span>
              <span>{formatRupiah(order.subtotal)}</span>
            </div>
            {(order.discount_amount ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>
                  Diskon{order.coupon_code ? <> <span className="font-mono">({order.coupon_code})</span></> : null}
                </span>
                <span>-{formatRupiah(order.discount_amount ?? 0)}</span>
              </div>
            )}
            <div className="flex justify-between text-neutral-500">
              <span>Ongkir</span>
              <span>{formatRupiah(order.shipping_cost)}</span>
            </div>
            <div className="flex justify-between text-neutral-500">
              <span>Biaya Layanan</span>
              <span>{formatRupiah(order.service_fee)}</span>
            </div>
            {(order.store_credit_used ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Saldo Toko Dipakai</span>
                <span>-{formatRupiah(order.store_credit_used ?? 0)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-100 pt-2 text-base font-bold text-neutral-950">
              <span>Total</span>
              <span>{formatRupiah(order.total_amount)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
