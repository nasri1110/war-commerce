import type { Metadata } from 'next';
import { AdminCategoryList } from '@/components/AdminCategoryList';

export const metadata: Metadata = {
  title: 'Kategori',
  description: 'Daftar kategori produk WarDrop.',
};

export default function AdminCategoriesPage() {
  return <AdminCategoryList />;
}
