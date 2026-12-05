import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/format';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSoft' | 'successSoft';
type Size = 'sm' | 'md';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-neutral-950 text-white shadow-soft hover:bg-neutral-800 hover:shadow-premium active:translate-y-px disabled:opacity-50 disabled:hover:bg-neutral-950 disabled:hover:shadow-soft',
  secondary:
    'border border-neutral-300 bg-white text-neutral-800 shadow-soft hover:border-neutral-950 hover:text-neutral-950 active:translate-y-px disabled:opacity-50',
  ghost: 'text-neutral-600 hover:bg-stone-100 hover:text-neutral-950 disabled:opacity-50',
  danger:
    'bg-red-600 text-white shadow-soft hover:bg-red-700 active:translate-y-px disabled:opacity-50',
  dangerSoft:
    'border border-red-200 bg-red-50 text-red-700 hover:border-red-400 hover:bg-red-100/70 active:translate-y-px disabled:opacity-50',
  successSoft:
    'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100/70 active:translate-y-px disabled:opacity-50',
};

const SIZES: Record<Size, string> = {
  sm: 'gap-1.5 rounded-lg px-3 py-1.5 text-xs',
  md: 'gap-2 rounded-xl px-4 py-2.5 text-sm',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = 'primary', size = 'md', className, type = 'button', ref, ...props }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center font-semibold transition-all duration-150 disabled:cursor-not-allowed disabled:active:translate-y-0',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
