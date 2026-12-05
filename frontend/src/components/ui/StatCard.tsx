import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/format';

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  sublabel?: string;
  dark?: boolean;
  className?: string;
}

export function StatCard({ icon: Icon, label, value, sublabel, dark = false, className }: StatCardProps) {
  return (
    <div
      className={cn(
        'group rounded-2xl border p-5 transition-all duration-200 sm:p-6',
        dark
          ? 'border-neutral-950 bg-neutral-950 text-white shadow-lift'
          : 'border-neutral-200/90 bg-white shadow-premium hover:-translate-y-0.5 hover:shadow-lift',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={cn(
            'text-[11px] font-semibold uppercase tracking-[0.14em]',
            dark ? 'text-brass-300' : 'text-neutral-500',
          )}
        >
          {label}
        </p>
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 transition-colors duration-200',
            dark
              ? 'bg-white/10 ring-white/15 text-brass-300'
              : 'bg-brass-50 ring-brass-100 text-brass-600 group-hover:bg-brass-100',
          )}
        >
          <Icon className="h-4 w-4" strokeWidth={1.75} />
        </span>
      </div>
      <p
        className={cn(
          'mt-3 font-display text-[26px] font-semibold leading-none tabular-nums tracking-tight sm:text-3xl',
          dark ? 'text-white' : 'text-neutral-950',
        )}
      >
        {value}
      </p>
      {sublabel && (
        <p className={cn('mt-2 text-xs', dark ? 'text-neutral-400' : 'text-neutral-500')}>{sublabel}</p>
      )}
    </div>
  );
}

interface ProgressBarProps {
  /** Persentase terisi 0–100. */
  pct: number;
  tone?: 'dark' | 'brass' | 'danger';
  className?: string;
}

export function ProgressBar({ pct, tone = 'dark', className }: ProgressBarProps) {
  const safePct = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const fill = tone === 'brass' ? 'bg-brass-500' : tone === 'danger' ? 'bg-red-500' : 'bg-neutral-950';
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-full bg-neutral-100', className)} aria-hidden="true">
      <div
        className={cn('h-full rounded-full transition-all duration-500 ease-out', fill)}
        style={{ width: `${safePct}%` }}
      />
    </div>
  );
}
