import type { Metadata } from 'next';
import { AdminCouponForm } from '@/components/AdminCouponForm';

export const metadata: Metadata = {
  title: 'Tambah Kupon',
  description: 'Buat kupon diskon baru untuk checkout WarDrop.',
};

export default function AdminCouponNewPage() {
  return <AdminCouponForm />;
}
