import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Semua Produk',
  description: 'Jelajahi seluruh katalog WarDrop: cari, saring per kategori, dan urutkan produk pilihanmu.',
};

export default function ProdukLayout({ children }: { children: React.ReactNode }) {
  return children;
}
