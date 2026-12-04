'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { StatusBadge } from '@/components/StatusBadge';
import type { Order } from '@/types/api';

export default function OrdersPage() {
  const { user, isLoading } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isLoading || !user) return;
    apiFetch<{ data: Order[] }>('/orders')
      .then((res) => setOrders(res.data.data || []))
      .finally(() => setLoading(false));
  }, [user, isLoading]);

  if (isLoading || loading) {
    return <div className="h-44 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Riwayat Pesanan</h1>
      </div>

      {orders.length === 0 ? (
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
                <StatusBadge status={order.status} />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="text-neutral-600">
                  {order.items.map((it) => `${it.product_name_snapshot} (×${it.qty})`).join(', ')}
                </div>
                <div className="font-semibold tabular-nums text-neutral-950">
                  {formatRupiah(order.total_amount)} • <span className="uppercase text-xs text-neutral-500">{order.payment_method}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
