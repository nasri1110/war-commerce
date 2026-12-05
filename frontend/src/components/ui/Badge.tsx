import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brass' | 'dark';

const TONES: Record<Tone, { pill: string; dot: string }> = {
  neutral: { pill: 'border-neutral-200 bg-neutral-100 text-neutral-600', dot: 'bg-neutral-400' },
  success: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' },
  warning: { pill: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  danger: { pill: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-500' },
  info: { pill: 'border-sky-200 bg-sky-50 text-sky-800', dot: 'bg-sky-500' },
  brass: { pill: 'border-brass-200 bg-brass-50 text-brass-700', dot: 'bg-brass-500' },
  dark: { pill: 'border-neutral-950 bg-neutral-950 text-white', dot: 'bg-brass-300' },
};

interface BadgeProps {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', dot = true, className, children }: BadgeProps) {
  const cfg = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
        cfg.pill,
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', cfg.dot)} />}
      {children}
    </span>
  );
}
