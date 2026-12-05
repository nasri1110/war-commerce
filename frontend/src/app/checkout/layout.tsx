import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Selesaikan pesananmu di WarDrop dengan QRIS, Virtual Account, atau COD terverifikasi.',
};

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
