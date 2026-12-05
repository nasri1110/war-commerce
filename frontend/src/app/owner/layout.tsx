import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dashboard Owner',
  description: 'Ringkasan penjualan, metode pembayaran, dan penyerapan stok rilis WarDrop.',
};

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
