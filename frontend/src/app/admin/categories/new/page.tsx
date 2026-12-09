import type { Metadata } from 'next';
import { AdminCategoryForm } from '@/components/AdminCategoryForm';

export const metadata: Metadata = {
  title: 'Tambah Kategori',
  description: 'Tambahkan kategori baru untuk mengelompokkan produk WarDrop.',
};

export default function AdminCategoryNewPage() {
  return <AdminCategoryForm />;
}
