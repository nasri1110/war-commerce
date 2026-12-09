import type { Metadata } from 'next';
import { AdminCategoryForm } from '@/components/AdminCategoryForm';

export const metadata: Metadata = {
  title: 'Edit Kategori',
  description: 'Perbarui nama dan slug kategori WarDrop.',
};

export default async function AdminCategoryEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminCategoryForm categoryId={Number(id)} />;
}
