'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { ShippingLabelPrint } from '@/components/ShippingLabelPrint';
import { DashboardSkeleton } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import type { ShippingLabel } from '@/types/api';

/**
 * Halaman cetak label kirim satu pesanan. Terproteksi sama seperti
 * panel admin: hanya admin/owner yang bisa membuka, dan data label
 * diambil dari endpoint admin (pembeli ditolak server).
 */
export default function OrderShippingLabelPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const orderId = Number(params?.id);

  const [label, setLabel] = useState<ShippingLabel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (isLoading) return;
    if (!user || (user.role !== 'admin' && user.role !== 'owner')) {
      router.push('/');
      return;
    }
    if (!Number.isInteger(orderId) || orderId <= 0) {
      setError('ID pesanan tidak valid.');
      setFetching(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<ShippingLabel>(`/admin/orders/${orderId}/shipping-label`);
        if (!cancelled) setLabel(res.data);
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
  }, [user, isLoading, router, orderId]);

  if (isLoading || fetching) return <DashboardSkeleton />;

  if (error || !label) {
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

  return <ShippingLabelPrint labels={[label]} />;
}
