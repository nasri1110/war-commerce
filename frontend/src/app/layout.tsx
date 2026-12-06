import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { Navbar } from '@/components/Navbar';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

// Font display untuk judul & angka besar: karakter grotesk tegas khas streetwear.
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});

export const metadata: Metadata = {
  title: {
    default: 'WarDrop — Curated Limited Release',
    template: '%s — WarDrop',
  },
  description: 'Platform rilis terbatas dan katalog pilihan dengan reservasi stok instan.',
  openGraph: {
    title: 'WarDrop — Curated Limited Release',
    description: 'Platform rilis terbatas dan katalog pilihan dengan reservasi stok instan.',
    siteName: 'WarDrop',
    locale: 'id_ID',
    type: 'website',
  },
  icons: {
    icon: '/favicon.svg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body
        className={`${plusJakarta.variable} ${spaceGrotesk.variable} font-sans min-h-screen bg-stone-50 text-neutral-950 antialiased flex flex-col`}
      >
        <AuthProvider>
          <Navbar />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
          <footer className="border-t border-neutral-200 bg-white">
            <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 py-6 text-xs text-neutral-500 sm:flex-row sm:items-center sm:px-6">
              <span>© {new Date().getFullYear()} WarDrop. Seluruh hak cipta dilindungi.</span>
              <span>QRIS • Virtual Account • Transfer Manual • COD Terverifikasi</span>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
