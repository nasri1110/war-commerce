'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Search, SearchX, TicketPercent, Trash2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { formatCouponValue, getCouponStatus } from '@/lib/coupon';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  DashboardSkeleton,
  EmptyState,
  Input,
  PageHeader,
  Pagination,
  ProgressBar,
  Toast,
} from '@/components/ui';
import type { Coupon } from '@/types/api';

const primaryLinkClass =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition-all duration-150 hover:bg-neutral-800 hover:shadow-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';
const secondaryLinkClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 shadow-soft transition-all duration-150 hover:border-neutral-950 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2';

/**
 * Halaman baca kupon (/admin/coupons): daftar, pencarian kode, dan
 * aktif/nonaktif. Membuat/mengubah kupon punya halaman sendiri, sama
 * seperti produk dan kategori, agar daftar tetap fokus untuk memindai
 * promosi yang berjalan.
 */
export function AdminCouponList() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [totalAll, setTotalAll] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [couponToDelete, setCouponToDelete] = useState<Coupon | null>(null);

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  // Pesan sukses dari halaman tambah/edit (?created=1 / ?updated=1),
  // lalu URL dibersihkan agar refresh tidak menampilkan toast lagi.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('created')) setFeedback('Kupon baru berhasil dibuat.');
    else if (params.has('updated')) setFeedback('Kupon diperbarui.');
    else return;
    window.history.replaceState(null, '', '/admin/coupons');
  }, []);

  const requestRef = useRef(0);
  const loadCoupons = useCallback(async (nextPage: number, nextPerPage: number, nextSearch: string) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), per_page: String(nextPerPage) });
      if (nextSearch) params.set('search', nextSearch);
      const res = await apiFetch<{ data: Coupon[] }>(`/admin/coupons?${params.toString()}`);
      if (requestRef.current !== requestId) return;
      const items = res.data.data || [];
      const pagination = res.meta.pagination ?? null;
      if (items.length === 0 && pagination && pagination.total > 0 && nextPage > 1) {
        setPage(nextPage - 1);
        return;
      }
      setCoupons(items);
      setMeta(pagination);
      if (!nextSearch && pagination) setTotalAll(pagination.total);
    } catch (err) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar kupon.');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && isAdmin) void loadCoupons(page, perPage, search);
  }, [isLoading, isAdmin, page, perPage, search, loadCoupons]);

  // Debounce pencarian: ketikan baru berlaku setelah berhenti ~300ms,
  // dan selalu kembali ke halaman pertama.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const toggleCouponActive = async (coupon: Coupon) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/coupons/${coupon.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !coupon.is_active }),
      });
      setFeedback(`Kupon "${coupon.code}" ${coupon.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`);
      await loadCoupons(page, perPage, search);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status kupon.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteCoupon = async () => {
    const coupon = couponToDelete;
    if (!coupon || busy) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/coupons/${coupon.id}`, { method: 'DELETE' });
      setFeedback(`Kupon "${coupon.code}" dihapus.`);
      setCouponToDelete(null);
      await loadCoupons(page, perPage, search);
    } catch (err) {
      // Kupon yang sudah dipakai ditolak backend (422) — pesannya
      // ditampilkan apa adanya; sarannya adalah menonaktifkan kupon.
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus kupon.');
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin) return <DashboardSkeleton />;

  return (
    <AdminShell active="coupons" counts={totalAll !== null ? { coupons: totalAll } : undefined}>
      <PageHeader
        eyebrow="Promosi"
        title="Kupon"
        description={`${totalAll ?? meta?.total ?? coupons.length} kupon terdaftar. Diskon dihitung server dari subtotal produk saat checkout.`}
      >
        <Link href="/admin/coupons/new" className={primaryLinkClass}>
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Tambah Kupon
        </Link>
      </PageHeader>

      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />

      <Card>
        <CardHeader
          eyebrow="Promosi"
          title="Daftar Kupon"
          description="Kupon yang sudah pernah dipakai tidak bisa dihapus — nonaktifkan sebagai gantinya."
        />
        <div className="px-5 pt-5 sm:px-6">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
              strokeWidth={2}
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari kode kupon…"
              className="pl-10 pr-10 font-mono uppercase"
              aria-label="Cari kupon"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 transition-colors hover:text-neutral-950"
                aria-label="Bersihkan pencarian"
              >
                <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          className={`mt-5 border-t border-neutral-100 transition-opacity duration-150 ${
            loading ? 'pointer-events-none opacity-50' : ''
          }`}
          aria-busy={loading}
        >
          <div className="divide-y divide-neutral-100">
            {coupons.length === 0 &&
              !loading &&
              (search ? (
                <EmptyState
                  icon={SearchX}
                  title={`Tidak ada kupon yang cocok dengan "${search}"`}
                  description="Coba kode lain, atau bersihkan pencarian untuk melihat semua kupon."
                  action={
                    <Button size="sm" variant="secondary" onClick={() => setSearchInput('')}>
                      Bersihkan pencarian
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={TicketPercent}
                  title="Belum ada kupon"
                  description="Buat kupon pertama untuk mulai memberi diskon saat checkout."
                  action={
                    <Link href="/admin/coupons/new" className={primaryLinkClass}>
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      Tambah Kupon
                    </Link>
                  }
                />
              ))}
            {coupons.map((c) => {
              const status = getCouponStatus(c);
              const quotaPct =
                c.quota !== null && c.quota > 0 ? Math.round((c.used_count / c.quota) * 100) : 0;
              const used = c.used_count > 0;
              return (
                <div
                  key={c.id}
                  className="space-y-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="break-all font-mono text-sm font-semibold tracking-tight text-neutral-950">
                          {c.code}
                        </span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                        <Badge tone={c.applies_to === 'regular_only' ? 'info' : 'neutral'}>
                          {c.applies_to === 'regular_only' ? 'Reguler Saja' : 'Semua Produk'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                        Diskon {formatCouponValue(c)} • Min. belanja {formatRupiah(c.min_purchase)}
                        {c.per_user_limit !== null ? ` • Maks ${c.per_user_limit}×/pengguna` : ''}
                        {c.starts_at ? ` • Mulai ${formatDateTimeID(c.starts_at)}` : ''}
                        {c.expires_at ? ` • Berakhir ${formatDateTimeID(c.expires_at)}` : ''}
                        {!c.starts_at && !c.expires_at ? ' • Tanpa batas waktu' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/admin/coupons/${c.id}/edit`} className={secondaryLinkClass}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Edit
                      </Link>
                      <Button
                        size="sm"
                        variant={c.is_active ? 'dangerSoft' : 'successSoft'}
                        onClick={() => void toggleCouponActive(c)}
                        disabled={busy}
                      >
                        {c.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                      <Button
                        size="sm"
                        variant="dangerSoft"
                        onClick={() => setCouponToDelete(c)}
                        disabled={busy || used}
                        title={
                          used
                            ? 'Sudah pernah dipakai, nonaktifkan kupon ini sebagai gantinya'
                            : undefined
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Hapus
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-medium tabular-nums text-neutral-500">
                      Terpakai {c.used_count}
                      {c.quota !== null ? `/${c.quota}` : ' (tanpa batas kuota)'}
                    </span>
                    {c.quota !== null && (
                      <ProgressBar
                        pct={quotaPct}
                        tone={quotaPct >= 100 ? 'danger' : 'dark'}
                        className="max-w-48 flex-1"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <Pagination
          meta={meta}
          onPageChange={setPage}
          onPerPageChange={(n) => {
            setPerPage(n);
            setPage(1);
          }}
          itemLabel="kupon"
          disabled={busy}
        />
      </Card>

      <ConfirmModal
        open={couponToDelete !== null}
        title="Hapus kupon?"
        description={`Kupon "${couponToDelete?.code ?? ''}" akan dihapus permanen. Bila kupon sudah pernah dipakai, penghapusan akan ditolak — nonaktifkan kupon sebagai gantinya.`}
        confirmLabel="Hapus Kupon"
        busy={busy}
        onConfirm={() => void confirmDeleteCoupon()}
        onClose={() => setCouponToDelete(null)}
      />
    </AdminShell>
  );
}
