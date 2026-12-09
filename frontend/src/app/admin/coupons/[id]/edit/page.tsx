import type { Metadata } from 'next';
import { AdminCouponForm } from '@/components/AdminCouponForm';

export const metadata: Metadata = {
  title: 'Edit Kupon',
  description: 'Perbarui kode, nilai, syarat, dan masa berlaku kupon WarDrop.',
};

export default async function AdminCouponEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminCouponForm couponId={Number(id)} />;
}
