import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Rilis Terbatas',
  description: 'Ikuti rilis terbatas WarDrop dan amankan stokmu sebelum kehabisan.',
};

export default function WarLayout({ children }: { children: React.ReactNode }) {
  return children;
}
