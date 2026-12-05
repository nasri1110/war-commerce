import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Riwayat Pesanan',
  description: 'Lihat status dan riwayat seluruh pesananmu di WarDrop.',
};

export default function OrdersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
