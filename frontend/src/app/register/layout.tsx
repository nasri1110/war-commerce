import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Buat Akun Baru',
  description: 'Daftar akun WarDrop untuk mengikuti rilis terbatas dan reservasi stok instan.',
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
