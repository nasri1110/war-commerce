'use client';

import { useState } from 'react';
import {
  CircleAlert,
  CircleCheck,
  Hourglass,
  Landmark,
  LoaderCircle,
  Undo2,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import {
  buildRefundAccountPayload,
  buyerRefundAction,
  formatRefundAccount,
  getRefundAccount,
  refundMethodLabel,
  validateRefundAccountForm,
  type RefundAccountFormValues,
} from '@/lib/refund';
import { Button, Field, Input, Select } from '@/components/ui';
import { RefundBadge } from './RefundBadge';
import type { Order } from '@/types/api';

const BANK_OPTIONS = [
  'BCA',
  'BNI',
  'BRI',
  'Mandiri',
  'Permata',
  'CIMB Niaga',
  'Danamon',
  'BSI',
  'Jago',
  'SeaBank',
  'Lainnya',
];

type RefundChoice = 'manual_transfer' | 'store_credit';

interface RefundPanelProps {
  order: Order;
  /** Dipanggil setelah aksi refund berhasil; pesanan terbaru bila server mengembalikannya. */
  onChanged: (updatedOrder?: Order) => void;
}

/**
 * Panel status refund untuk pembeli di halaman detail pesanan.
 * Menampilkan penjelasan per status, pilihan tujuan refund untuk COD,
 * dan form rekening tujuan untuk refund VA / transfer manual.
 */
export function RefundPanel({ order, onChanged }: RefundPanelProps) {
  const [choice, setChoice] = useState<RefundChoice>('manual_transfer');
  const [bankSelect, setBankSelect] = useState('BCA');
  const [bankOther, setBankOther] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof RefundAccountFormValues, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refundStatus = order.refund_status ?? 'none';
  // Panel tampil untuk semua status refund, dan juga pada pesanan lunas
  // belum dikirim yang masih menunggu data dari pembeli (mengisi data
  // mengubah status menjadi pending di server, lalu admin memproses).
  const action = buyerRefundAction(order);
  if (refundStatus === 'none' && action === null) return null;

  const refundAmount = order.refund_amount ?? order.total_amount;
  const refundAccount = getRefundAccount(order);
  const showChoice = action === 'choice';
  const showAccountForm = action === 'account';
  const awaitingBuyerData = refundStatus === 'none' || refundStatus === 'pending';

  const applyServerErrors = (err: ApiError) => {
    const mapped: Partial<Record<keyof RefundAccountFormValues, string>> = {};
    (['bank', 'account_number', 'account_name'] as const).forEach((key) => {
      const messages = err.errors[key];
      if (messages && messages.length > 0) mapped[key] = messages[0];
    });
    setFieldErrors(mapped);
  };

  const finishWith = (res: { data: unknown }) => {
    const data = res.data as Partial<Order> | null;
    if (data && typeof data === 'object' && 'order_number' in data) {
      onChanged(data as Order);
    } else {
      onChanged();
    }
  };

  const handleSubmitChoice = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<Order>(`/orders/${order.order_number}/refund-choice`, {
        method: 'POST',
        body: JSON.stringify({ choice }),
      });
      finishWith(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan pilihan refund.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const form: RefundAccountFormValues = {
      bank: bankSelect === 'Lainnya' ? bankOther : bankSelect,
      account_number: accountNumber,
      account_name: accountName,
    };
    const validationError = validateRefundAccountForm(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await apiFetch<Order>(`/orders/${order.order_number}/refund-account`, {
        method: 'POST',
        body: JSON.stringify(buildRefundAccountPayload(form)),
      });
      finishWith(res);
    } catch (err) {
      if (err instanceof ApiError) {
        applyServerErrors(err);
        setError(err.message);
      } else {
        setError('Gagal menyimpan rekening tujuan.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-md border border-neutral-200 bg-white p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-neutral-950">
          <Undo2 className="h-4.5 w-4.5" strokeWidth={2} /> Pengembalian Dana (Refund)
        </h2>
        <RefundBadge status={refundStatus} />
      </div>

      <p className="text-sm text-neutral-700 tabular-nums">
        Nominal refund: <strong className="text-neutral-950">{formatRupiah(refundAmount)}</strong>
        {order.refund_method && (
          <>
            {' '}• Metode: <strong className="text-neutral-950">{refundMethodLabel(order.refund_method)}</strong>
          </>
        )}
      </p>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {awaitingBuyerData && (
        <div className="space-y-4">
          <p className="flex items-start gap-2 text-sm text-neutral-700">
            <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={2} />
            {showChoice
              ? refundStatus === 'none'
                ? 'Apabila pesanan ini dibatalkan, dana COD Anda akan dikembalikan. Pilih tujuan pengembalian dana di bawah ini agar admin dapat memproses refund tanpa menunggu.'
                : 'Pesanan Anda dibatalkan dan dana akan dikembalikan. Karena pembayaran dilakukan dengan COD, silakan pilih tujuan pengembalian dana di bawah ini.'
              : showAccountForm
                ? refundStatus === 'none'
                  ? 'Apabila pesanan ini dibatalkan, dana Anda akan dikembalikan ke rekening berikut. Isi rekening tujuan di bawah ini agar refund dapat diproses tanpa menunggu.'
                  : 'Pesanan Anda dibatalkan dan dana akan dikembalikan ke rekening Anda. Isi rekening tujuan di bawah ini agar refund dapat diproses.'
                : order.refund_method === 'store_credit'
                  ? 'Dana akan dikembalikan sebagai saldo toko dan dapat dipakai untuk pesanan berikutnya. Proses ini sedang menunggu penyelesaian dari toko.'
                  : 'Data refund Anda sudah kami terima. Refund sedang menunggu untuk diproses admin — tidak ada tindakan lain yang perlu Anda lakukan.'}
          </p>

          {refundAccount && (
            <p className="rounded border border-neutral-200 bg-stone-50 px-4 py-3 text-sm text-neutral-700">
              Rekening tujuan: <strong className="text-neutral-950">{formatRefundAccount(refundAccount)}</strong>
            </p>
          )}

          {showChoice && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Pilihan tujuan refund">
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded border p-4 transition-colors ${
                    choice === 'manual_transfer'
                      ? 'border-neutral-950 bg-stone-50'
                      : 'border-neutral-200 bg-white hover:border-neutral-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="refund-choice"
                    value="manual_transfer"
                    checked={choice === 'manual_transfer'}
                    onChange={() => setChoice('manual_transfer')}
                    className="mt-1 h-4 w-4 accent-neutral-950"
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-neutral-950">
                      <Landmark className="h-4 w-4" strokeWidth={2} /> Transfer ke rekening saya
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      Dana ditransfer manual ke rekening bank Anda. Anda akan diminta mengisi nomor rekening.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded border p-4 transition-colors ${
                    choice === 'store_credit'
                      ? 'border-neutral-950 bg-stone-50'
                      : 'border-neutral-200 bg-white hover:border-neutral-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="refund-choice"
                    value="store_credit"
                    checked={choice === 'store_credit'}
                    onChange={() => setChoice('store_credit')}
                    className="mt-1 h-4 w-4 accent-neutral-950"
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-neutral-950">
                      <Wallet className="h-4 w-4" strokeWidth={2} /> Saldo toko
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      Dana masuk sebagai saldo toko dan bisa langsung dipakai saat checkout berikutnya.
                    </span>
                  </span>
                </label>
              </div>
              <Button onClick={handleSubmitChoice} disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan Pilihan Refund'}
              </Button>
            </div>
          )}

          {showAccountForm && (
            <form onSubmit={handleSubmitAccount} className="space-y-4 rounded border border-neutral-200 bg-stone-50 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Bank *" error={fieldErrors.bank} htmlFor="refund-bank">
                  <Select
                    id="refund-bank"
                    value={bankSelect}
                    onChange={(e) => setBankSelect(e.target.value)}
                    aria-label="Bank rekening tujuan"
                  >
                    {BANK_OPTIONS.map((bank) => (
                      <option key={bank} value={bank}>
                        {bank}
                      </option>
                    ))}
                  </Select>
                </Field>
                {bankSelect === 'Lainnya' && (
                  <Field label="Nama Bank Lainnya *" htmlFor="refund-bank-other">
                    <Input
                      id="refund-bank-other"
                      placeholder="Mis. Bank Jago"
                      value={bankOther}
                      onChange={(e) => setBankOther(e.target.value)}
                    />
                  </Field>
                )}
                <Field
                  label="Nomor Rekening *"
                  hint="Hanya angka, 6–20 digit."
                  error={fieldErrors.account_number}
                  htmlFor="refund-account-number"
                >
                  <Input
                    id="refund-account-number"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Mis. 1234567890"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field
                  label="Nama Pemilik Rekening *"
                  hint="Sesuai nama pada buku tabungan / m-banking."
                  error={fieldErrors.account_name}
                  htmlFor="refund-account-name"
                >
                  <Input
                    id="refund-account-name"
                    placeholder="Mis. Arif Muhammad"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                  />
                </Field>
              </div>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan Rekening Tujuan'}
              </Button>
            </form>
          )}
        </div>
      )}

      {refundStatus === 'processing' && (
        <p className="flex items-start gap-2 text-sm text-neutral-700">
          <LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-sky-600" strokeWidth={2} />
          Refund Anda sedang diproses
          {refundAccount ? (
            <>
              {' '}ke <strong className="text-neutral-950">{formatRefundAccount(refundAccount)}</strong>
            </>
          ) : null}
          . Dana akan masuk sesuai waktu proses bank/gateway — halaman ini akan memperbarui statusnya.
        </p>
      )}

      {refundStatus === 'completed' && (
        <div className="space-y-2 text-sm text-neutral-700">
          <p className="flex items-start gap-2">
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2} />
            Refund selesai. Dana sebesar{' '}
            <strong className="tabular-nums text-neutral-950">{formatRupiah(refundAmount)}</strong> telah
            dikembalikan melalui <strong className="text-neutral-950">{refundMethodLabel(order.refund_method)}</strong>
            {order.refunded_at ? (
              <>
                {' '}pada <strong className="text-neutral-950">{formatDateTimeID(order.refunded_at)}</strong>
              </>
            ) : null}
            .
          </p>
          {refundAccount && (
            <p className="text-neutral-600">
              Rekening tujuan: <strong className="text-neutral-950">{formatRefundAccount(refundAccount)}</strong>
            </p>
          )}
          {order.refund_reference && (
            <p className="text-neutral-600">
              Referensi refund: <span className="font-mono text-neutral-950">{order.refund_reference}</span>
            </p>
          )}
          {order.refund_method === 'store_credit' && (
            <p className="text-neutral-600">
              Saldo toko Anda sudah bertambah — lihat rinciannya di halaman Profil pada seksi Saldo Toko.
            </p>
          )}
        </div>
      )}

      {refundStatus === 'failed' && (
        <p className="flex items-start gap-2 text-sm text-neutral-700">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={2} />
          Maaf, proses refund mengalami kendala
          {order.refund_failure_reason ? (
            <>
              {' '}(<span className="text-neutral-950">{order.refund_failure_reason}</span>)
            </>
          ) : null}
          . Tim toko akan mencoba memprosesnya kembali — Anda tidak perlu mengisi ulang data. Bila status ini tidak
          berubah dalam 1×24 jam, hubungi admin toko dengan menyebutkan nomor pesanan Anda.
        </p>
      )}
    </section>
  );
}
