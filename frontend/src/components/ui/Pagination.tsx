'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/format';
import type { PaginationMeta } from '@/lib/api';

type PageItem = number | 'ellipsis';

/**
 * Jendela nomor halaman: semua halaman bila sedikit; bila banyak,
 * tampilkan halaman pertama, terakhir, dan tetangga halaman aktif
 * dengan ellipsis di celahnya.
 */
export function buildPageItems(current: number, last: number): PageItem[] {
  if (last <= 7) {
    return Array.from({ length: last }, (_, i) => i + 1);
  }

  const pages = [...new Set([1, last, current - 1, current, current + 1])]
    .filter((p) => p >= 1 && p <= last)
    .sort((a, b) => a - b);

  const items: PageItem[] = [];
  let prev = 0;
  for (const page of pages) {
    if (prev && page - prev > 1) items.push('ellipsis');
    items.push(page);
    prev = page;
  }
  return items;
}

interface PaginationProps {
  meta: PaginationMeta | null;
  onPageChange: (page: number) => void;
  onPerPageChange?: (perPage: number) => void;
  perPageOptions?: number[];
  itemLabel?: string;
  disabled?: boolean;
  className?: string;
}

const PAGE_BUTTON_CLASS =
  'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-semibold tabular-nums transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-40';

export function Pagination({
  meta,
  onPageChange,
  onPerPageChange,
  perPageOptions = [10, 15, 25, 50],
  itemLabel = 'item',
  disabled = false,
  className,
}: PaginationProps) {
  if (!meta || meta.total === 0) return null;

  const { current_page: current, last_page: last, per_page: perPage, total, from, to } = meta;
  const items = buildPageItems(current, last);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-neutral-100 px-5 py-4 sm:px-6',
        className,
      )}
    >
      <p className="text-xs text-neutral-500">
        Menampilkan{' '}
        <span className="font-semibold tabular-nums text-neutral-900">
          {from ?? 0}–{to ?? 0}
        </span>{' '}
        dari <span className="font-semibold tabular-nums text-neutral-900">{total}</span> {itemLabel}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        {onPerPageChange && (
          <label className="flex items-center gap-2 text-xs text-neutral-500">
            Per halaman
            <select
              value={perPage}
              disabled={disabled}
              onChange={(e) => onPerPageChange(Number(e.target.value))}
              className="h-8 rounded-lg border border-neutral-300 bg-white px-2 text-xs font-semibold tabular-nums text-neutral-800 shadow-soft transition-all duration-150 hover:border-neutral-950 focus:border-neutral-950 focus:outline-none focus:ring-4 focus:ring-neutral-950/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Jumlah item per halaman"
            >
              {perPageOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}

        <nav className="flex items-center gap-1.5" aria-label="Navigasi halaman">
          <button
            type="button"
            disabled={disabled || current <= 1}
            onClick={() => onPageChange(current - 1)}
            className={cn(
              PAGE_BUTTON_CLASS,
              'gap-1 border-neutral-300 bg-white text-neutral-700 shadow-soft hover:border-neutral-950 hover:text-neutral-950',
            )}
            aria-label="Halaman sebelumnya"
          >
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          {items.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="px-1 text-xs text-neutral-400" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={disabled}
                onClick={() => onPageChange(item)}
                aria-current={item === current ? 'page' : undefined}
                aria-label={`Halaman ${item}`}
                className={cn(
                  PAGE_BUTTON_CLASS,
                  item === current
                    ? 'border-neutral-950 bg-neutral-950 text-white shadow-soft'
                    : 'border-neutral-300 bg-white text-neutral-700 shadow-soft hover:border-neutral-950 hover:text-neutral-950',
                )}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={disabled || current >= last}
            onClick={() => onPageChange(current + 1)}
            className={cn(
              PAGE_BUTTON_CLASS,
              'gap-1 border-neutral-300 bg-white text-neutral-700 shadow-soft hover:border-neutral-950 hover:text-neutral-950',
            )}
            aria-label="Halaman berikutnya"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </nav>
      </div>
    </div>
  );
}
