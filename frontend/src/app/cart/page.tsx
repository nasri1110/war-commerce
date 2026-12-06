'use client';

import Link from 'next/link';
import { ProductImage } from '@/components/ui/ProductImage';
import { useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';

export default function CartPage() {
  const { user, cart, refreshCart, isLoading } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  if (isLoading) {
    return <div className="h-40 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  if (!user) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-10 text-center">
        <p className="text-sm text-neutral-600">Silakan masuk untuk melihat tas belanja Anda.</p>
        <Link href="/login" className="mt-4 inline-block rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white">
          Masuk Sekarang
        </Link>
      </div>
    );
  }

  const updateQty = async (itemId: number, newQty: number) => {
    if (newQty < 1) return;
    setBusyId(itemId);
    setError(null);
    try {
      await apiFetch(`/cart/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ qty: newQty }),
      });
      await refreshCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah jumlah.');
    } finally {
      setBusyId(null);
    }
  };

  const removeItem = async (itemId: number) => {
    setBusyId(itemId);
    setError(null);
    try {
      await apiFetch(`/cart/items/${itemId}`, { method: 'DELETE' });
      await refreshCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus item.');
    } finally {
      setBusyId(null);
    }
  };

  const items = cart?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Tas Belanja</h1>
        <Link href="/" className="text-xs font-medium text-neutral-600 hover:text-neutral-950 underline">
          Lanjut Belanja
        </Link>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {items.length === 0 ? (
        <div className="rounded-md border border-neutral-200 bg-white p-12 text-center">
          <p className="text-sm text-neutral-500">Tas belanja Anda masih kosong.</p>
          <Link href="/" className="mt-4 inline-block rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white">
            Lihat Koleksi
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white lg:col-span-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-4">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-neutral-100">
                    <ProductImage src={item.product.thumbnail_url} alt={item.product.name} sizes="64px" iconClassName="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-neutral-950">{item.product.name}</h3>
                      {item.is_war_item && (
                        <span className="rounded border border-neutral-300 bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-800">
                          Limited Release
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500">
                      {item.variant.name} • {formatRupiah(item.unit_price)}
                    </p>
                    <p className="text-[11px] text-neutral-400">
                      Tersedia: {item.available_stock}
                      {item.max_qty_per_user ? ` • Maks ${item.max_qty_per_user}/akun` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="flex items-center gap-1 rounded-xl border border-neutral-300 bg-white p-1">
                    <button
                      type="button"
                      disabled={busyId === item.id || item.qty <= 1}
                      onClick={() => updateQty(item.id, item.qty - 1)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-700 transition-colors hover:bg-stone-100 disabled:opacity-30"
                      aria-label="Kurangi jumlah"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-6 text-center text-xs font-semibold tabular-nums">{item.qty}</span>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => updateQty(item.id, item.qty + 1)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-700 transition-colors hover:bg-stone-100 disabled:opacity-30"
                      aria-label="Tambah jumlah"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="text-right font-semibold tabular-nums text-neutral-950">
                    {formatRupiah(item.line_total)}
                  </div>

                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => removeItem(item.id)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-700"
                    title="Hapus"
                    aria-label={`Hapus ${item.product.name} dari tas`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="h-fit rounded-md border border-neutral-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-neutral-900">Ringkasan</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-neutral-500">
                <span>Total Item</span>
                <span className="text-neutral-950">{cart?.item_count} pcs</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>Estimasi Berat</span>
                <span className="text-neutral-950">{((cart?.total_weight_gram ?? 0) / 1000).toFixed(2)} kg</span>
              </div>
              <div className="flex justify-between border-t border-neutral-200 pt-3 text-base font-semibold tabular-nums">
                <span>Subtotal</span>
                <span className="text-neutral-950">{formatRupiah(cart?.subtotal ?? 0)}</span>
              </div>
            </div>

            {cart?.has_war_items && (
              <p className="rounded border border-neutral-200 bg-stone-50 p-3 text-xs text-neutral-600">
                Stok rilis terbatas baru dikunci setelah Anda menekan tombol Buat Pesanan di halaman Checkout.
              </p>
            )}

            <Link
              href="/checkout"
              className="block w-full rounded bg-neutral-950 py-3 text-center text-xs font-semibold text-white hover:bg-neutral-800"
            >
              Lanjut ke Checkout
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
