import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Detail Pesanan',
  description: 'Detail dan status pembayaran pesananmu di WarDrop.',
};

export default function OrderDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
