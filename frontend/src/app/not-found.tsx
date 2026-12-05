import type { Metadata } from 'next';
import Link from 'next/link';
import { PackageSearch } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Halaman Tidak Ditemukan',
  description: 'Halaman yang kamu cari tidak ditemukan di WarDrop.',
};

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-neutral-200 bg-white">
        <PackageSearch className="h-6 w-6 text-neutral-500" />
      </span>
      <p className="mt-6 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">Error 404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">Halaman Tidak Ditemukan</h1>
      <p className="mt-2 text-sm leading-relaxed text-neutral-600">
        Tautan yang kamu buka sudah tidak tersedia atau alamatnya keliru. Kembali ke katalog untuk melihat rilis dan produk yang masih tersedia.
      </p>
      <Link
        href="/"
        className="mt-6 rounded border border-neutral-950 bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
      >
        Kembali ke Beranda
      </Link>
    </div>
  );
}
