import type { Metadata } from 'next';
import { AdminProductForm } from '@/components/AdminProductForm';

export const metadata: Metadata = {
  title: 'Edit Produk',
  description: 'Perbarui detail, gambar, varian, harga, dan stok produk WarDrop.',
};

export default async function AdminProductEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminProductForm productId={Number(id)} />;
}
