'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { ChevronDown, Menu, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/format';

export interface AdminSidebarItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon: LucideIcon;
  /** Bila ada, menu dirender sebagai tautan halaman (bukan tombol tab). */
  href?: string;
}

interface AdminSidebarProps<T extends string> {
  items: AdminSidebarItem<T>[];
  active: T;
  onChange?: (id: T) => void;
}

/**
 * Navigasi utama panel admin.
 *
 * Desktop: sidebar vertikal yang tetap terlihat saat konten di-scroll.
 * Mobile/tablet: sidebar dilipat menjadi tombol "Menu Admin" agar area
 * kerja tetap lega, lalu membuka daftar menu vertikal yang sama.
 */
export function AdminSidebar<T extends string>({ items, active, onChange }: AdminSidebarProps<T>) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuId = useId();
  const activeItem = items.find((item) => item.id === active);

  const selectItem = (id: T) => {
    onChange?.(id);
    setMobileOpen(false);
  };

  return (
    <aside className="min-w-0 lg:sticky lg:top-24">
      <button
        type="button"
        aria-expanded={mobileOpen}
        aria-controls={menuId}
        onClick={() => setMobileOpen((open) => !open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-left shadow-premium transition-colors hover:border-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 lg:hidden"
      >
        <span className="flex min-w-0 items-center gap-3">
          <Menu className="h-4 w-4 shrink-0 text-neutral-500" strokeWidth={2} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
              Menu Admin
            </span>
            <span className="block truncate text-sm font-semibold text-neutral-950">
              {activeItem?.label ?? 'Pilih menu'}
            </span>
          </span>
        </span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-150', mobileOpen && 'rotate-180')}
          strokeWidth={2}
          aria-hidden="true"
        />
      </button>

      <nav
        id={menuId}
        aria-label="Menu panel admin"
        className={cn(
          'mt-3 rounded-2xl border border-neutral-200/90 bg-white p-2 shadow-premium lg:mt-0 lg:block',
          mobileOpen ? 'block' : 'hidden',
        )}
      >
        <p className="hidden px-3 pb-2 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-500 lg:block">
          Menu Admin
        </p>
        <ul className="space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;

            const className = cn(
              'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2',
              isActive
                ? 'bg-neutral-950 text-white shadow-soft'
                : 'text-neutral-600 hover:bg-stone-100 hover:text-neutral-950',
            );
            const content = (
              <>
                <Icon
                  className={cn('h-4 w-4 shrink-0', isActive ? 'text-brass-300' : 'text-neutral-400')}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {typeof item.count === 'number' && (
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold leading-none tabular-nums',
                      isActive ? 'bg-brass-400/90 text-neutral-950' : 'bg-stone-100 text-neutral-500',
                    )}
                  >
                    {item.count}
                  </span>
                )}
              </>
            );

            return (
              <li key={item.id}>
                {item.href ? (
                  <Link
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={className}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => selectItem(item.id)}
                    className={className}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
