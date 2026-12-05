'use client';

import { useEffect } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { cn } from '@/lib/format';

interface ToastProps {
  feedback: string | null;
  error: string | null;
  onCloseFeedback: () => void;
  onCloseError: () => void;
}

/**
 * Notifikasi melayang untuk hasil aksi panel. State tetap dimiliki halaman;
 * komponen ini hanya menampilkan dan menutup otomatis setelah beberapa detik.
 */
export function Toast({ feedback, error, onCloseFeedback, onCloseError }: ToastProps) {
  useEffect(() => {
    if (!feedback) return undefined;
    const t = setTimeout(onCloseFeedback, 5000);
    return () => clearTimeout(t);
  }, [feedback, onCloseFeedback]);

  useEffect(() => {
    if (!error) return undefined;
    const t = setTimeout(onCloseError, 7000);
    return () => clearTimeout(t);
  }, [error, onCloseError]);

  if (!feedback && !error) return null;

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[min(92vw,380px)] flex-col gap-2.5">
      {feedback && (
        <div
          role="status"
          className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-2xl border border-emerald-200/80 bg-white/95 p-4 shadow-lift backdrop-blur"
        >
          <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" strokeWidth={1.75} />
          <p className="min-w-0 flex-1 text-sm font-medium leading-snug text-neutral-900">{feedback}</p>
          <button
            type="button"
            onClick={onCloseFeedback}
            aria-label="Tutup notifikasi"
            className="shrink-0 rounded-md p-1 text-neutral-400 transition-colors hover:bg-stone-100 hover:text-neutral-950"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-2xl border border-red-200/80 bg-white/95 p-4 shadow-lift backdrop-blur"
        >
          <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" strokeWidth={1.75} />
          <p className="min-w-0 flex-1 text-sm font-medium leading-snug text-neutral-900">{error}</p>
          <button
            type="button"
            onClick={onCloseError}
            aria-label="Tutup notifikasi"
            className={cn('shrink-0 rounded-md p-1 text-neutral-400 transition-colors hover:bg-stone-100 hover:text-neutral-950')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
