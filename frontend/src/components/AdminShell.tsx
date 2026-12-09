'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  MessageSquareText,
  Package,
  ShoppingBag,
  Tags,
  TicketPercent,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api';
import { AdminSidebar, type AdminSidebarItem } from '@/components/AdminSidebar';

export type AdminSection =
  | 'dashboard'
  | 'orders'
  | 'products'
  | 'categories'
  | 'war'
  | 'users'
  | 'coupons'
  | 'reviews';

export type AdminCounts = Partial<Record<AdminSection, number>>;

interface AdminShellProps {
  active: AdminSection;
  counts?: AdminCounts;
  /** Dipakai panel utama agar seksi non-produk tetap berpindah tanpa reload. */
  onSelectSection?: (section: AdminSection) => void;
  children: ReactNode;
}

const COUNT_ENDPOINTS: Partial<Record<AdminSection, string>> = {
  orders: '/admin/orders?page=1&per_page=5',
  products: '/admin/products?page=1&per_page=5',
  war: '/admin/war-events?page=1&per_page=5',
  users: '/admin/users?page=1&per_page=5',
  coupons: '/admin/coupons?page=1&per_page=5',
};

/**
 * Kerangka bersama semua halaman admin: sidebar di kiri, konten di kanan.
 *
 * Dashboard adalah halaman awal (/admin); produk, kategori, dan kupon
 * halaman tersendiri, seksi lain masih berupa tab di panel utama
 * (/admin?tab=...). Badge jumlah diambil dari
 * halaman pemanggil bila sudah diketahui; sisanya dimuat ringan di sini
 * agar sidebar konsisten di halaman mana pun.
 */
export function AdminShell({ active, counts, onSelectSection, children }: AdminShellProps) {
  const { user } = useAuth();
  const [fetchedCounts, setFetchedCounts] = useState<AdminCounts>({});

  useEffect(() => {
    if (!user || (user.role !== 'admin' && user.role !== 'owner')) return undefined;

    let cancelled = false;
    const missing = (Object.keys(COUNT_ENDPOINTS) as AdminSection[]).filter(
      (section) => counts?.[section] === undefined,
    );
    const needCategories = counts?.categories === undefined;
    if (missing.length === 0 && !needCategories) return undefined;

    void (async () => {
      const next: AdminCounts = {};
      await Promise.all([
        ...missing.map(async (section) => {
          try {
            const res = await apiFetch<{ data: unknown[] }>(COUNT_ENDPOINTS[section] as string);
            const total = res.meta.pagination?.total;
            if (typeof total === 'number') next[section] = total;
          } catch {
            // Badge bersifat pelengkap: kegagalan muat tidak boleh
            // mengganggu halaman yang sedang dibuka.
          }
        }),
        ...(needCategories
          ? [
              (async () => {
                try {
                  const res = await apiFetch<unknown[]>('/admin/categories');
                  if (Array.isArray(res.data)) next.categories = res.data.length;
                } catch {
                  // Lihat catatan di atas.
                }
              })(),
            ]
          : []),
      ]);
      if (!cancelled && Object.keys(next).length > 0) {
        setFetchedCounts((prev) => ({ ...prev, ...next }));
      }
    })();

    return () => {
      cancelled = true;
    };
    // counts sengaja tidak jadi dependensi: badge awal cukup dimuat sekali
    // per halaman, nilai terbaru dari pemanggil tetap menang lewat merge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const mergedCounts: AdminCounts = { ...fetchedCounts, ...counts };

  // Seksi yang sudah punya halaman sendiri; sisanya tab panel utama.
  const pageHrefs: Partial<Record<AdminSection, string>> = {
    dashboard: '/admin',
    products: '/admin/products',
    categories: '/admin/categories',
    coupons: '/admin/coupons',
  };

  const sectionItem = (
    id: AdminSection,
    label: string,
    icon: AdminSidebarItem<AdminSection>['icon'],
  ): AdminSidebarItem<AdminSection> => ({
    id,
    label,
    icon,
    count: mergedCounts[id],
    // Di panel utama seksi tab adalah tombol; dari halaman lain menu
    // yang sama menjadi tautan ke tab tersebut.
    href: pageHrefs[id] ?? (onSelectSection ? undefined : `/admin?tab=${id}`),
  });

  return (
    <div className="animate-fade-up grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
      <AdminSidebar
        active={active}
        onChange={onSelectSection}
        items={[
          sectionItem('dashboard', 'Dashboard', LayoutDashboard),
          sectionItem('orders', 'Pesanan', ShoppingBag),
          sectionItem('products', 'Produk', Package),
          sectionItem('categories', 'Kategori', Tags),
          sectionItem('war', 'Rilis', Zap),
          sectionItem('users', 'Customer & COD', Users),
          sectionItem('coupons', 'Kupon', TicketPercent),
          sectionItem('reviews', 'Ulasan', MessageSquareText),
        ]}
      />
      <div className="min-w-0 space-y-8">{children}</div>
    </div>
  );
}
