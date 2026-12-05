import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Wishlist',
  description: 'Produk yang kamu simpan untuk dibeli nanti di WarDrop.',
};

export default function WishlistLayout({ children }: { children: React.ReactNode }) {
  return children;
}
