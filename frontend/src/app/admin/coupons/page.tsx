import type { Metadata } from 'next';
import { AdminCouponList } from '@/components/AdminCouponList';

export const metadata: Metadata = {
  title: 'Kupon',
  description: 'Daftar kupon diskon WarDrop.',
};

export default function AdminCouponsPage() {
  return <AdminCouponList />;
}
