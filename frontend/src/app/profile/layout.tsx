import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Profil & Buku Alamat',
  description: 'Kelola profil, buku alamat, dan password akun WarDrop kamu.',
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
