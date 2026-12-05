import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Tas Belanja',
  description: 'Periksa isi tas belanja dan ringkasan pesananmu sebelum checkout di WarDrop.',
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
