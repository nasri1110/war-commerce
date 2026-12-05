import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Panel Admin',
  description: 'Kelola produk, jadwal rilis terbatas, dan pesanan di WarDrop.',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
