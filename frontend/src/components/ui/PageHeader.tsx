import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  description?: string;
  children?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-5 border-b border-neutral-200 pb-6">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-600">
          <span className="h-px w-6 bg-brass-400" aria-hidden="true" />
          {eyebrow}
        </p>
        <h1 className="mt-2 font-display text-[28px] font-semibold leading-none tracking-tight text-neutral-950 sm:text-[32px]">
          {title}
        </h1>
        {description && <p className="mt-2 max-w-xl text-sm text-neutral-500">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface TabsProps<T extends string> {
  items: TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}

export function Tabs<T extends string>({ items, active, onChange, ariaLabel }: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex flex-wrap gap-1 rounded-2xl border border-neutral-200/90 bg-white p-1.5 shadow-premium"
    >
      {items.map((t) => {
        const isActive = active === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150',
              isActive
                ? 'bg-neutral-950 text-white shadow-soft'
                : 'text-neutral-500 hover:bg-stone-100 hover:text-neutral-950',
            )}
          >
            {t.label}
            {typeof t.count === 'number' && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none',
                  isActive ? 'bg-brass-400/90 text-neutral-950' : 'bg-stone-100 text-neutral-500',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
