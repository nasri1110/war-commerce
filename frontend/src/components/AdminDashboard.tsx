'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  CalendarClock,
  CircleCheck,
  Clock,
  Hourglass,
  Package,
  ReceiptText,
  ShoppingBag,
  TriangleAlert,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { cn, formatDateTimeID, formatRupiah } from '@/lib/format';
import { AdminShell } from '@/components/AdminShell';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge, Button, Card, CardHeader, DashboardSkeleton, EmptyState, PageHeader, Toast } from '@/components/ui';
import type { OrderStatus } from '@/types/api';

interface DashboardData {
  kpi: {
    revenue_today: number;
    paid_orders_today: number;
    orders_today: number;
    revenue_14_days: number;
    active_products: number;
    categories: number;
    customers: number;
  };
  sales_series: { date: string; revenue: number; orders: number }[];
  action_queue: {
    pending_approval: number;
    pending_payment: number;
    manual_proof_pending: number;
    paid_to_process: number;
    processing: number;
    low_stock_variants: number;
    low_stock_threshold: number;
  };
  low_stock: {
    id: number;
    product_id: number;
    product_name: string | null;
    sku: string;
    variant_name: string;
    stock_regular: number;
  }[];
  war_events: {
    id: number;
    title: string;
    slug: string;
    start_at: string;
    end_at: string;
    status: string;
    checkout_mode: string;
    is_live: boolean;
  }[];
  recent_orders: {
    id: number;
    order_number: string;
    customer_name: string | null;
    status: OrderStatus;
    total_amount: number;
    created_at: string;
  }[];
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sublabel,
  href,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sublabel: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-neutral-200 bg-white p-5 shadow-soft transition-all duration-150 hover:border-neutral-950 hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-950 text-brass-300">
          <Icon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </span>
        <ArrowRight
          className="h-4 w-4 text-neutral-300 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-neutral-950"
          strokeWidth={2}
          aria-hidden="true"
        />
      </span>
      <span className="mt-4 block text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {label}
      </span>
      <span className="mt-1 block truncate font-display text-2xl font-semibold tracking-tight text-neutral-950">
        {value}
      </span>
      <span className="mt-1 block text-xs leading-relaxed text-neutral-500">{sublabel}</span>
    </Link>
  );
}

function QueueRow({
  icon: Icon,
  label,
  count,
  description,
  href,
  urgent,
}: {
  icon: LucideIcon;
  label: string;
  count: number;
  description: string;
  href: string;
  urgent?: boolean;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-950 sm:px-6"
    >
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
          urgent && count > 0 ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' : 'bg-stone-100 text-neutral-600',
        )}
      >
        <Icon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-neutral-950">{label}</span>
        <span className="block truncate text-xs text-neutral-500">{description}</span>
      </span>
      <span
        className={cn(
          'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums',
          urgent && count > 0 ? 'bg-neutral-950 text-brass-300' : 'bg-stone-100 text-neutral-600',
        )}
      >
        {count}
      </span>
    </Link>
  );
}

const dayLabel = (isoDate: string) =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }).format(
    new Date(`${isoDate}T00:00:00+07:00`),
  );

/**
 * Dashboard operasional admin (/admin): ringkasan hari ini, grafik
 * penjualan 14 hari, dan antrean yang butuh tindakan, agar admin tahu
 * kondisi toko tanpa membuka satu per satu menu.
 */
export function AdminDashboard() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  useEffect(() => {
    if (isLoading || !isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<DashboardData>('/admin/dashboard');
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Gagal memuat dashboard admin.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, isAdmin]);

  const maxRevenue = useMemo(
    () => Math.max(1, ...(data?.sales_series.map((d) => d.revenue) ?? [1])),
    [data],
  );

  if (isLoading || !isAdmin || loading) return <DashboardSkeleton />;

  return (
    <AdminShell active="dashboard">
      <PageHeader
        eyebrow="Operasional"
        title="Dashboard"
        description="Ringkasan toko hari ini, penjualan 14 hari terakhir, dan pekerjaan yang menunggu tindakanmu."
      />

      <Toast feedback={null} error={error} onCloseFeedback={() => {}} onCloseError={() => setError(null)} />

      {!data ? (
        <Card>
          <EmptyState
            icon={TriangleAlert}
            title="Dashboard tidak dapat dimuat"
            description={error ?? 'Coba muat ulang halaman ini.'}
            action={
              <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
                Muat Ulang
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              icon={Banknote}
              label="Omzet Lunas Hari Ini"
              value={formatRupiah(data.kpi.revenue_today)}
              sublabel={`${data.kpi.paid_orders_today} pesanan lunas • ${formatRupiah(data.kpi.revenue_14_days)} dalam 14 hari`}
              href="/admin?tab=orders"
            />
            <KpiCard
              icon={ReceiptText}
              label="Pesanan Hari Ini"
              value={String(data.kpi.orders_today)}
              sublabel="Semua pesanan masuk sejak tengah malam WIB"
              href="/admin?tab=orders"
            />
            <KpiCard
              icon={Package}
              label="Produk Aktif"
              value={String(data.kpi.active_products)}
              sublabel={`${data.kpi.categories} kategori di katalog`}
              href="/admin/products"
            />
            <KpiCard
              icon={Users}
              label="Customer Terdaftar"
              value={String(data.kpi.customers)}
              sublabel="Akun pembeli yang terdaftar di toko"
              href="/admin?tab=users"
            />
          </div>

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Card>
              <CardHeader
                eyebrow="Penjualan"
                title="Omzet Lunas 14 Hari Terakhir"
                description="Dihitung dari waktu pembayaran lunas, per hari WIB."
                actions={<Badge tone="neutral">{formatRupiah(data.kpi.revenue_14_days)}</Badge>}
              />
              <div className="px-5 pb-6 pt-6 sm:px-6">
                <div
                  className="flex h-48 items-end gap-1.5 sm:gap-2.5"
                  role="img"
                  aria-label={`Grafik omzet lunas 14 hari terakhir, total ${formatRupiah(data.kpi.revenue_14_days)}`}
                >
                  {data.sales_series.map((day, index) => {
                    const isToday = index === data.sales_series.length - 1;
                    const height = Math.max(2, Math.round((day.revenue / maxRevenue) * 100));
                    return (
                      <div key={day.date} className="flex h-full min-w-0 flex-1 flex-col items-center gap-2">
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className={cn(
                              'w-full rounded-t-lg transition-all duration-300',
                              isToday ? 'bg-neutral-950' : day.revenue > 0 ? 'bg-brass-400' : 'bg-stone-200',
                            )}
                            style={{ height: `${height}%` }}
                            title={`${dayLabel(day.date)}: ${formatRupiah(day.revenue)} dari ${day.orders} pesanan lunas`}
                          />
                        </div>
                        <span
                          className={cn(
                            'w-full truncate text-center text-[10px] tabular-nums',
                            isToday ? 'font-bold text-neutral-950' : 'text-neutral-400',
                          )}
                        >
                          {new Date(`${day.date}T00:00:00+07:00`).getDate()}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-neutral-100 pt-3 text-xs text-neutral-500">
                  <span>{dayLabel(data.sales_series[0].date)}</span>
                  <span className="font-medium text-neutral-950">Hari ini</span>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Perlu Tindakan"
                title="Antrean Operasional"
                description="Yang paling mendesak tampil paling atas."
              />
              <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
                <QueueRow
                  icon={Hourglass}
                  label="Menunggu Persetujuan War"
                  count={data.action_queue.pending_approval}
                  description="Pembeli menunggu keputusan admin"
                  href="/admin?tab=orders"
                  urgent
                />
                <QueueRow
                  icon={ReceiptText}
                  label="Bukti Transfer Menunggu Verifikasi"
                  count={data.action_queue.manual_proof_pending}
                  description="Periksa bukti pembayaran manual"
                  href="/admin?tab=orders"
                  urgent
                />
                <QueueRow
                  icon={CircleCheck}
                  label="Lunas, Siap Diproses"
                  count={data.action_queue.paid_to_process}
                  description="Siapkan dan kemas pesanan"
                  href="/admin?tab=orders"
                  urgent
                />
                <QueueRow
                  icon={Clock}
                  label="Menunggu Pembayaran"
                  count={data.action_queue.pending_payment}
                  description="Belum lunas dari pembeli"
                  href="/admin?tab=orders"
                />
                <QueueRow
                  icon={TriangleAlert}
                  label="Varian Stok Menipis"
                  count={data.action_queue.low_stock_variants}
                  description={`Stok reguler ${data.action_queue.low_stock_threshold} atau kurang`}
                  href="/admin/products"
                  urgent
                />
              </div>
            </Card>
          </div>

          <div className="grid items-start gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-1">
              <CardHeader eyebrow="Inventaris" title="Stok Paling Mendesak" />
              <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
                {data.low_stock.length === 0 && (
                  <EmptyState
                    icon={Package}
                    title="Stok aman"
                    description="Tidak ada varian aktif yang stoknya menipis."
                  />
                )}
                {data.low_stock.map((item) => (
                  <Link
                    key={item.id}
                    href={`/admin/products/${item.product_id}/edit`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-neutral-950">
                        {item.product_name ?? 'Produk'}
                      </span>
                      <span className="block truncate text-xs text-neutral-500">
                        {item.variant_name} • {item.sku}
                      </span>
                    </span>
                    <Badge tone="warning">Stok {item.stock_regular}</Badge>
                  </Link>
                ))}
              </div>
            </Card>

            <Card className="xl:col-span-1">
              <CardHeader eyebrow="Rilis Terbatas" title="War Aktif & Mendatang" />
              <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
                {data.war_events.length === 0 && (
                  <EmptyState
                    icon={Zap}
                    title="Belum ada rilis terjadwal"
                    description="Jadwalkan rilis terbatas berikutnya dari menu Rilis."
                  />
                )}
                {data.war_events.map((event) => (
                  <Link
                    key={event.id}
                    href="/admin?tab=war"
                    className="block px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-neutral-950">{event.title}</span>
                      <Badge tone={event.is_live ? 'success' : 'neutral'}>
                        {event.is_live ? 'Live' : 'Terjadwal'}
                      </Badge>
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500">
                      <CalendarClock className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                      {formatDateTimeID(event.start_at)} – {formatDateTimeID(event.end_at)}
                    </span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      {event.checkout_mode === 'approval' ? 'Mode persetujuan admin' : 'Mode bayar langsung'}
                    </span>
                  </Link>
                ))}
              </div>
            </Card>

            <Card className="xl:col-span-1">
              <CardHeader
                eyebrow="Pesanan"
                title="Pesanan Terbaru"
                actions={
                  <Link
                    href="/admin?tab=orders"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 transition-colors hover:text-neutral-950"
                  >
                    Lihat semua <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  </Link>
                }
              />
              <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
                {data.recent_orders.length === 0 && (
                  <EmptyState
                    icon={ShoppingBag}
                    title="Belum ada pesanan"
                    description="Pesanan pembeli akan tampil di sini."
                  />
                )}
                {data.recent_orders.map((order) => (
                  <Link
                    key={order.id}
                    href="/admin?tab=orders"
                    className="block px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate font-mono text-xs font-semibold text-neutral-950">
                        {order.order_number}
                      </span>
                      <StatusBadge status={order.status} />
                    </span>
                    <span className="mt-1.5 flex items-center justify-between gap-3 text-xs text-neutral-500">
                      <span className="truncate">{order.customer_name ?? 'Pembeli'}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-neutral-950">
                        {formatRupiah(order.total_amount)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[11px] text-neutral-400">
                      {formatDateTimeID(order.created_at)}
                    </span>
                  </Link>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </AdminShell>
  );
}
