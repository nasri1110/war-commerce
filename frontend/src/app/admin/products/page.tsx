import type { Metadata } from 'next';
import { AdminProductList } from '@/components/AdminProductList';

export const metadata: Metadata = {
  title: 'Produk',
  description: 'Daftar produk, varian, harga, dan stok WarDrop.',
};

export default function AdminProductsPage() {
  return <AdminProductList />;
}
