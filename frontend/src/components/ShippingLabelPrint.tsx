'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LABEL_SIZES, DEFAULT_LABEL_SIZE, type LabelSizeId } from '@/lib/shippingLabel';
import type { ShippingLabel as ShippingLabelData, ShippingLabelBatch } from '@/types/api';
import { ShippingLabel } from './ShippingLabel';

interface ShippingLabelPrintProps {
  labels: ShippingLabelData[];
  rejected?: ShippingLabelBatch['rejected'];
}

/**
 * Area cetak label kirim: toolbar (pilihan ukuran A6/thermal + tombol
 * cetak) yang tidak ikut tercetak, lalu daftar label — satu label per
 * halaman saat dicetak.
 *
 * Isolasi cetak memakai teknik visibility: saat @media print, semua
 * elemen halaman disembunyikan kecuali `.label-print-root`, sehingga
 * navbar/footer aplikasi tidak ikut tercetak tanpa perlu mengubah
 * layout global. `@page` mengikuti ukuran yang dipilih.
 */
export function ShippingLabelPrint({ labels, rejected = [] }: ShippingLabelPrintProps) {
  const [size, setSize] = useState<LabelSizeId>(DEFAULT_LABEL_SIZE);
  const dims = LABEL_SIZES[size];

  const printCss = `
    @page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: 0; }
    @media print {
      body * { visibility: hidden !important; }
      .label-print-root, .label-print-root * { visibility: visible !important; }
      .label-print-root {
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      .shipping-label {
        page-break-after: always;
        break-after: page;
        box-shadow: none !important;
        margin: 0 !important;
      }
      .shipping-label:last-child {
        page-break-after: auto;
        break-after: auto;
      }
    }
  `;

  return (
    <div className="space-y-6">
      <style>{printCss}</style>

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
            Label Kirim Siap Cetak
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {labels.length} label siap dicetak. Periksa penerima dan nominal COD sebelum mencetak.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border border-neutral-300 bg-white p-1"
            role="group"
            aria-label="Ukuran label"
          >
            {(Object.keys(LABEL_SIZES) as LabelSizeId[]).map((sizeId) => (
              <button
                key={sizeId}
                type="button"
                onClick={() => setSize(sizeId)}
                aria-pressed={size === sizeId}
                className={
                  size === sizeId
                    ? 'rounded-lg bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white'
                    : 'rounded-lg px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:text-neutral-950'
                }
              >
                {LABEL_SIZES[sizeId].label}
              </button>
            ))}
          </div>
          <Button onClick={() => window.print()} disabled={labels.length === 0}>
            <Printer className="h-4 w-4" strokeWidth={2} />
            Cetak Label
          </Button>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 shadow-soft transition-all duration-150 hover:border-neutral-950 hover:text-neutral-950"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            Kembali ke Admin
          </Link>
        </div>
      </div>

      {rejected.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden">
          <p className="font-semibold">{rejected.length} pesanan tidak dapat dicetak labelnya:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {rejected.map((item) => (
              <li key={item.order_id}>
                Pesanan #{item.order_id}: {item.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {labels.length === 0 ? (
        <p className="rounded-xl border border-neutral-200 bg-white px-4 py-6 text-center text-sm text-neutral-500 print:hidden">
          Tidak ada label yang dapat dicetak untuk pilihan ini.
        </p>
      ) : (
        <div className="label-print-root flex flex-col items-center gap-6">
          {labels.map((label) => (
            <div key={label.order_id} className="shadow-premium print:shadow-none">
              <ShippingLabel label={label} size={size} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
