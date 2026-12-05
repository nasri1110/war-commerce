'use client';

import { TriangleAlert } from 'lucide-react';
import './globals.css';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-stone-50 text-neutral-950 antialiased">
        <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full border border-red-200 bg-red-50">
            <TriangleAlert className="h-6 w-6 text-red-600" />
          </span>
          <p className="mt-6 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">Terjadi Kesalahan</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950">WarDrop Sedang Bermasalah</h1>
          <p className="mt-2 text-sm leading-relaxed text-neutral-600">
            Aplikasi gagal dimuat sepenuhnya. Coba muat ulang halaman ini — kalau masih gagal, tunggu beberapa saat lalu coba lagi.
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 rounded border border-neutral-950 bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
          >
            Coba Lagi
          </button>
          {error.digest && <p className="mt-4 font-mono text-[11px] text-neutral-400">Kode: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
