'use client';

import { Star } from 'lucide-react';
import { cn } from '@/lib/format';

interface StarRatingProps {
  /** Nilai 0-5. Untuk tampilan rata-rata, bintang terisi = pembulatan terdekat. */
  value: number;
  /** Bila diberikan, bintang menjadi tombol pemilih rating 1-5. */
  onChange?: (value: number) => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  disabled?: boolean;
}

const SIZE_CLASS = {
  sm: 'h-3.5 w-3.5',
  md: 'h-5 w-5',
  lg: 'h-7 w-7',
} as const;

/** Bintang rating (Lucide Star): mode tampil atau mode pilih. */
export function StarRating({ value, onChange, size = 'md', className, disabled = false }: StarRatingProps) {
  const filledCount = Math.max(0, Math.min(5, Math.round(value)));
  const stars = [1, 2, 3, 4, 5];

  if (!onChange) {
    return (
      <span
        role="img"
        aria-label={`Rating ${value} dari 5`}
        className={cn('inline-flex items-center gap-0.5', className)}
      >
        {stars.map((star) => (
          <Star
            key={star}
            aria-hidden="true"
            className={cn(
              SIZE_CLASS[size],
              star <= filledCount ? 'fill-brass-400 text-brass-500' : 'fill-neutral-200 text-neutral-300',
            )}
            strokeWidth={1.75}
          />
        ))}
      </span>
    );
  }

  return (
    <span role="radiogroup" aria-label="Pilih rating" className={cn('inline-flex items-center gap-1', className)}>
      {stars.map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={`Beri rating ${star} dari 5`}
          disabled={disabled}
          onClick={() => onChange(star)}
          className="rounded p-0.5 transition-transform duration-100 hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Star
            aria-hidden="true"
            className={cn(
              SIZE_CLASS[size],
              star <= filledCount ? 'fill-brass-400 text-brass-500' : 'fill-neutral-100 text-neutral-300',
            )}
            strokeWidth={1.75}
          />
        </button>
      ))}
    </span>
  );
}
