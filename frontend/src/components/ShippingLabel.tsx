import { Banknote, MapPin, Package, Phone, Truck } from 'lucide-react';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { formatWeightGram, LABEL_SIZES, type LabelSizeId } from '@/lib/shippingLabel';
import type { ShippingLabel as ShippingLabelData } from '@/types/api';

interface ShippingLabelProps {
  label: ShippingLabelData;
  size?: LabelSizeId;
}

/**
 * Satu label kirim siap cetak (pengirim, penerima, kurir, berat, isi
 * paket, penanda COD + nominal tagihan, dan ringkasan invoice).
 *
 * Ukuran fisik mengikuti `size` (A6 105×148mm atau thermal 100×150mm)
 * lewat satuan mm agar hasil cetak sesuai kertas label. Warna sengaja
 * hitam-putih kontras tinggi supaya terbaca jelas di printer thermal.
 * Aturan cetak (@page + isolasi area label) ada di ShippingLabelPrint.
 */
export function ShippingLabel({ label, size = 'a6' }: ShippingLabelProps) {
  const dims = LABEL_SIZES[size];
  const { sender, recipient, courier, payment, totals } = label;

  return (
    <article
      className="shipping-label flex flex-col overflow-hidden border-2 border-neutral-950 bg-white text-neutral-950"
      style={{ width: `${dims.widthMm}mm`, height: `${dims.heightMm}mm` }}
      aria-label={`Label kirim pesanan ${label.order_number}`}
    >
      {/* Kepala: pengirim + kurir */}
      <header className="flex items-start justify-between gap-3 border-b-2 border-neutral-950 px-3 py-2">
        <div className="min-w-0">
          <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-neutral-500">Pengirim</p>
          <p className="truncate text-sm font-bold leading-tight">{sender.name}</p>
          {sender.address && (
            <p className="mt-0.5 line-clamp-2 text-[9px] leading-snug text-neutral-600">{sender.address}</p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="inline-flex items-center gap-1 text-[8px] font-bold uppercase tracking-[0.18em] text-neutral-500">
            <Truck className="h-3 w-3" strokeWidth={2} />
            Kurir
          </p>
          <p className="text-base font-black uppercase leading-tight tracking-tight">{courier.label}</p>
          {label.tracking_number && (
            <p className="font-mono text-[9px] font-semibold">Resi: {label.tracking_number}</p>
          )}
        </div>
      </header>

      {/* Penerima: dibuat paling besar agar mudah dibaca kurir */}
      <section className="border-b border-dashed border-neutral-400 px-3 py-2">
        <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-neutral-500">Penerima</p>
        <p className="mt-0.5 text-xl font-black leading-tight tracking-tight">{recipient.name}</p>
        {recipient.phone && (
          <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold">
            <Phone className="h-3 w-3" strokeWidth={2} />
            {recipient.phone}
          </p>
        )}
        <p className="mt-1 flex items-start gap-1 text-[11px] font-medium leading-snug">
          <MapPin className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} />
          <span>{recipient.address_line}</span>
        </p>
      </section>

      {/* Meta pesanan */}
      <section className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-dashed border-neutral-400 px-3 py-1.5 text-[10px]">
        <span>
          No. Order: <span className="font-mono font-bold">{label.order_number}</span>
        </span>
        <span>{formatDateTimeID(label.order_date)}</span>
        <span className="inline-flex items-center gap-1">
          <Package className="h-3 w-3" strokeWidth={2} />
          {formatWeightGram(label.total_weight_gram)} ({label.billable_weight_kg} kg)
        </span>
        <span>{label.item_count} item</span>
      </section>

      {/* Penanda pembayaran */}
      {payment.is_cod ? (
        <section className="flex items-center justify-between gap-2 bg-neutral-950 px-3 py-2 text-white">
          <span className="inline-flex items-center gap-1.5 text-sm font-black uppercase tracking-wide">
            <Banknote className="h-4 w-4" strokeWidth={2} />
            COD — Tagih
          </span>
          <span className="text-lg font-black tabular-nums leading-none">
            {formatRupiah(payment.cod_amount_due ?? totals.total_amount)}
          </span>
        </section>
      ) : (
        <section className="flex items-center justify-between gap-2 border-b border-dashed border-neutral-400 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide">
          <span>Non-COD</span>
          <span>{payment.method_label}</span>
        </section>
      )}

      {/* Isi paket */}
      <section className="min-h-0 flex-1 px-3 py-2">
        <p className="text-[8px] font-bold uppercase tracking-[0.18em] text-neutral-500">Isi Paket</p>
        <ul className="mt-1 space-y-0.5 text-[10px] leading-snug">
          {label.items.map((item, idx) => (
            <li key={`${item.sku ?? item.product_name}-${idx}`} className="flex items-baseline justify-between gap-2">
              <span className="min-w-0">
                <span className="font-semibold">{item.product_name}</span>
                {item.variant_name && <span className="text-neutral-600"> — {item.variant_name}</span>}
              </span>
              <span className="shrink-0 font-bold tabular-nums">×{item.qty}</span>
            </li>
          ))}
        </ul>
        {label.notes && (
          <p className="mt-1.5 border border-dashed border-neutral-400 px-1.5 py-1 text-[9px] leading-snug">
            Catatan: {label.notes}
          </p>
        )}
      </section>

      {/* Ringkasan invoice */}
      <footer className="border-t-2 border-neutral-950 px-3 py-2 text-[10px]">
        <dl className="space-y-0.5 tabular-nums">
          <div className="flex justify-between">
            <dt className="text-neutral-600">Subtotal</dt>
            <dd>{formatRupiah(totals.subtotal)}</dd>
          </div>
          {totals.discount_amount > 0 && (
            <div className="flex justify-between">
              <dt className="text-neutral-600">
                Diskon{totals.coupon_code ? ` (${totals.coupon_code})` : ''}
              </dt>
              <dd>−{formatRupiah(totals.discount_amount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-neutral-600">Ongkir</dt>
            <dd>{formatRupiah(totals.shipping_cost)}</dd>
          </div>
          {totals.service_fee > 0 && (
            <div className="flex justify-between">
              <dt className="text-neutral-600">Biaya layanan</dt>
              <dd>{formatRupiah(totals.service_fee)}</dd>
            </div>
          )}
          {totals.store_credit_used > 0 && (
            <div className="flex justify-between">
              <dt className="text-neutral-600">Saldo toko dipakai</dt>
              <dd>−{formatRupiah(totals.store_credit_used)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-neutral-300 pt-1 text-xs font-black">
            <dt>Total</dt>
            <dd>{formatRupiah(totals.total_amount)}</dd>
          </div>
        </dl>
      </footer>
    </article>
  );
}
