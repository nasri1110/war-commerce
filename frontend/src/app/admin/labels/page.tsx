'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { ShippingLabelPrint } from '@/components/ShippingLabelPrint';
import { DashboardSkeleton } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { parseLabelIdsParam } from '@/lib/shippingLabel';
import type { ShippingLabelBatch } from '@/types/api';

/**
 * Halaman cetak label kirim batch: /admin/labels?ids=1,2,3
 * Data diambil dari POST /admin/orders/shipping-labels; pesanan yang
 * tidak memenuhi syarat dilaporkan di halaman (tidak ikut tercetak).
 * Terproteksi sama seperti panel admin (admin/owner saja).
 */
function BatchShippingLabelsContent() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const idsParam = searchParams.get('ids');

  const [batch, setBatch] = useState<ShippingLabelBatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (isLoading) return;
    if (!user || (user.role !== 'admin' && user.role !== 'owner')) {
      router.push('/');
      return;
    }

    const orderIds = parseLabelIdsParam(idsParam);
    if (orderIds.length === 0) {
      setError('Tidak ada pesanan terpilih. Pilih pesanan dari tab Pesanan lalu coba lagi.');
      setFetching(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<ShippingLabelBatch>('/admin/orders/shipping-labels', {
          method: 'POST',
          body: JSON.stringify({ order_ids: orderIds }),
        });
        if (!cancelled) setBatch(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Gagal memuat data label kirim.');
        }
      } finally {
        if (!cancelled) setFetching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, isLoading, router, idsParam]);

  if (isLoading || fetching) return <DashboardSkeleton />;

  if (error || !batch) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-red-200 bg-red-50 px-5 py-6 text-center">
        <TriangleAlert className="mx-auto h-6 w-6 text-red-600" strokeWidth={1.75} />
        <p className="mt-3 text-sm font-semibold text-red-800">
          {error ?? 'Data label kirim tidak ditemukan.'}
        </p>
        <Link
          href="/admin"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-800 hover:border-neutral-950 hover:text-neutral-950"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          Kembali ke Admin
        </Link>
      </div>
    );
  }

  return <ShippingLabelPrint labels={batch.labels} rejected={batch.rejected} />;
}

export default function BatchShippingLabelsPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <BatchShippingLabelsContent />
    </Suspense>
  );
}
