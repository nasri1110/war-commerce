'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from './Button';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** Detail terstruktur opsional di bawah deskripsi (mis. rincian refund). */
  children?: ReactNode;
}

/** Modal konfirmasi untuk tindakan destruktif — pengganti window.confirm. */
export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  busy = false,
  onConfirm,
  onClose,
  children,
}: ConfirmModalProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    // Pindahkan fokus ke modal (tombol Batal adalah pilihan aman) dan
    // kembalikan ke elemen pemicu saat modal ditutup, agar pengguna
    // keyboard tidak kehilangan posisi.
    const previouslyFocused = document.activeElement as HTMLElement | null;
    cancelButtonRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      previouslyFocused?.focus?.();
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-950/45 p-4 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md animate-scale-in rounded-3xl border border-neutral-200/80 bg-white p-6 shadow-lift sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 ring-1 ring-red-100">
          <TriangleAlert className="h-5 w-5 text-red-600" strokeWidth={1.75} />
        </span>
        <h2 className="mt-4 font-display text-lg font-semibold tracking-tight text-neutral-950">{title}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-neutral-500">{description}</p>
        {children}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancelButtonRef} variant="secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy}>
            {busy ? 'Memproses...' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
