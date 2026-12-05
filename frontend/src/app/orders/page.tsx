'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { StatusBadge } from '@/components/StatusBadge';
import { RefundBadge } from '@/components/RefundBadge';
import type { Order } from '@/types/api';

export default function OrdersPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: Order[] }>('/orders');
      setOrders(res.data.data || []);
    } catch (err) {
      // Kegagalan memuat bukan berarti "belum ada transaksi" — tampilkan error + opsi coba lagi.
      setError(err instanceof ApiError ? err.message : 'Gagal memuat riwayat pesanan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push('/login');
      return;
    }
    loadOrders();
  }, [user, isLoading, router, loadOrders]);

  if (isLoading || loading) {
    return <div className="h-44 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Riwayat Pesanan</h1>
      </div>

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm text-red-800">{error}</p>
          <button
            type="button"
            onClick={loadOrders}
            className="mt-4 rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            Coba Lagi
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-md border border-neutral-200 bg-white p-12 text-center text-sm text-neutral-500">
          Belum ada transaksi.
        </div>
      ) : (
        <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/orders/${order.order_number}`}
              className="block p-4 hover:bg-stone-50 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-sm font-semibold text-neutral-950">{order.order_number}</span>
                  <span className="ml-3 text-xs text-neutral-500">{formatDateTimeID(order.created_at)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={order.status} />
                  <RefundBadge status={order.refund_status} />
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="text-neutral-600">
                  {order.items.map((it) => `${it.product_name_snapshot} (×${it.qty})`).join(', ')}
                </div>
                <div className="font-semibold tabular-nums text-neutral-950">
                  {formatRupiah(order.total_amount)} • <span className="uppercase text-xs text-neutral-500">{order.payment_method}</span>
                </div>
              </div>

              {(order.store_credit_used ?? 0) > 0 && (
                <p className="mt-1.5 text-xs tabular-nums text-emerald-700">
                  Termasuk saldo toko dipakai: {formatRupiah(order.store_credit_used ?? 0)}
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
