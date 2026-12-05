'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-red-200 bg-red-50">
        <TriangleAlert className="h-6 w-6 text-red-600" />
      </span>
      <p className="mt-6 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">Terjadi Kesalahan</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">Ada yang Tidak Beres</h1>
      <p className="mt-2 text-sm leading-relaxed text-neutral-600">
        Halaman ini gagal dimuat. Coba muat ulang — kalau masih gagal, kembali ke beranda dan coba lagi beberapa saat lagi.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={reset}
          className="rounded border border-neutral-950 bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
        >
          Coba Lagi
        </button>
        <Link
          href="/"
          className="rounded border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-950 transition hover:bg-stone-100"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </div>
  );
}
