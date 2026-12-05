import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Detail Produk',
  description: 'Lihat detail, varian, dan ketersediaan stok produk di katalog WarDrop.',
};

export default function ProductDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
