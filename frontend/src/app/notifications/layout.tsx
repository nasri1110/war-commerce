import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Notifikasi',
  description: 'Lihat seluruh notifikasi pesanan dan rilis WarDrop kamu.',
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
