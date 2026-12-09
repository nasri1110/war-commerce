import type { Metadata } from 'next';
import { AdminProductForm } from '@/components/AdminProductForm';

export const metadata: Metadata = {
  title: 'Tambah Produk',
  description: 'Tambahkan produk baru beserta gambar dan variannya ke katalog WarDrop.',
};

export default function AdminProductNewPage() {
  return <AdminProductForm />;
}
