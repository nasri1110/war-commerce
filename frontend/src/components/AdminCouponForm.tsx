'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Pencil, Plus, TicketPercent, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import {
  buildCouponPayload,
  formatCouponValue,
  getCouponStatus,
  type CouponFormValues,
} from '@/lib/coupon';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { AdminShell } from '@/components/AdminShell';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  DashboardSkeleton,
  Field,
  Input,
  PageHeader,
  ProgressBar,
  Select,
  Switch,
  Toast,
} from '@/components/ui';
import type { Coupon } from '@/types/api';

const CODE_PATTERN = /^[A-Z0-9_-]+$/;

const emptyForm = (): CouponFormValues => ({
  code: '',
  type: 'percent',
  value: '10',
  min_purchase: '0',
  max_discount: '',
  quota: '',
  per_user_limit: '',
  starts_at: '',
  expires_at: '',
  is_active: true,
  applies_to: 'all',
});

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function optionalInt(raw: string): number | null {
  return raw.trim() === '' ? null : Number(raw);
}

/**
 * Halaman tambah/edit kupon (/admin/coupons/new dan
 * /admin/coupons/[id]/edit), terpisah dari daftar seperti produk dan
 * kategori: form fokus satu tugas, ringkasan pratinjau di samping, dan
 * perubahan belum tersimpan tidak hilang diam-diam.
 */
export function AdminCouponForm({ couponId }: { couponId?: number }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const isEditing = couponId !== undefined;

  const [form, setForm] = useState<CouponFormValues>(emptyForm);
  const [usedCount, setUsedCount] = useState(0);
  const [loadingCoupon, setLoadingCoupon] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const initialSnapshotRef = useRef(JSON.stringify(emptyForm()));

  const isAdmin = user?.role === 'admin' || user?.role === 'owner';

  useEffect(() => {
    if (!isLoading && !isAdmin) router.replace('/');
  }, [isLoading, isAdmin, router]);

  useEffect(() => {
    if (isLoading || !isAdmin || !isEditing) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<Coupon>(`/admin/coupons/${couponId}`);
        if (cancelled) return;
        const coupon = res.data;
        const loaded: CouponFormValues = {
          code: coupon.code,
          type: coupon.type,
          value: String(coupon.value),
          min_purchase: String(coupon.min_purchase),
          max_discount: coupon.max_discount === null ? '' : String(coupon.max_discount),
          quota: coupon.quota === null ? '' : String(coupon.quota),
          per_user_limit: coupon.per_user_limit === null ? '' : String(coupon.per_user_limit),
          starts_at: coupon.starts_at ? toLocalInput(coupon.starts_at) : '',
          expires_at: coupon.expires_at ? toLocalInput(coupon.expires_at) : '',
          is_active: coupon.is_active,
          applies_to: coupon.applies_to,
        };
        setForm(loaded);
        setUsedCount(coupon.used_count);
        initialSnapshotRef.current = JSON.stringify(loaded);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError ? err.message : 'Gagal memuat kupon yang akan diubah.',
        );
      } finally {
        if (!cancelled) setLoadingCoupon(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoading, isAdmin, isEditing, couponId]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== initialSnapshotRef.current,
    [form],
  );

  // Cegah perubahan belum tersimpan hilang karena tab ditutup/refresh.
  useEffect(() => {
    if (!isDirty || busy) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty, busy]);

  const goBackToList = useCallback(() => {
    if (isDirty && !busy) {
      setConfirmDiscard(true);
      return;
    }
    router.push('/admin/coupons');
  }, [isDirty, busy, router]);

  const update = <K extends keyof CouponFormValues>(key: K, value: CouponFormValues[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const code = form.code.trim().toUpperCase();
    if (!code) {
      setError('Kode kupon wajib diisi.');
      return;
    }
    if (!CODE_PATTERN.test(code)) {
      setError('Kode kupon hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah.');
      return;
    }
    const value = Number(form.value);
    if (!Number.isInteger(value) || value <= 0) {
      setError('Nilai kupon harus bilangan bulat lebih besar dari 0.');
      return;
    }
    if (form.type === 'percent' && value > 100) {
      setError('Nilai kupon persen maksimal 100.');
      return;
    }
    const minPurchase = form.min_purchase.trim() === '' ? 0 : Number(form.min_purchase);
    if (!Number.isInteger(minPurchase) || minPurchase < 0) {
      setError('Min. belanja harus bilangan bulat 0 atau lebih.');
      return;
    }
    const optionalFields: Array<[string, string]> = [
      ['Maks. diskon', form.type === 'percent' ? form.max_discount : ''],
      ['Kuota total', form.quota],
      ['Batas per pengguna', form.per_user_limit],
    ];
    for (const [label, raw] of optionalFields) {
      const parsed = optionalInt(raw);
      if (parsed !== null && (!Number.isInteger(parsed) || parsed < 1)) {
        setError(`${label} harus bilangan bulat lebih besar dari 0, atau kosongkan untuk tanpa batas.`);
        return;
      }
    }
    if (form.starts_at && form.expires_at && new Date(form.expires_at) <= new Date(form.starts_at)) {
      setError('Tanggal berakhir harus setelah tanggal mulai.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const payload = buildCouponPayload(form);
      if (isEditing) {
        await apiFetch(`/admin/coupons/${couponId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        router.push('/admin/coupons?updated=1');
      } else {
        await apiFetch('/admin/coupons', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        router.push('/admin/coupons?created=1');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan kupon.');
      setBusy(false);
    }
  };

  if (isLoading || !isAdmin || loadingCoupon) return <DashboardSkeleton />;

  const previewValue = Number(form.value);
  const previewStatus = getCouponStatus({
    is_active: form.is_active,
    starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
    expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : null,
    quota: optionalInt(form.quota),
    used_count: usedCount,
  });
  const previewQuota = optionalInt(form.quota);
  const quotaPct =
    previewQuota !== null && previewQuota > 0 ? Math.round((usedCount / previewQuota) * 100) : 0;

  const actionButtons = (
    <>
      <Button variant="secondary" onClick={goBackToList} disabled={busy}>
        Batal
      </Button>
      <Button type="submit" disabled={busy || loadError !== null}>
        {isEditing ? (
          <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        )}
        {busy ? 'Menyimpan...' : isEditing ? 'Simpan Perubahan' : 'Simpan Kupon'}
      </Button>
    </>
  );

  return (
    <AdminShell active="coupons">
      <div>
        <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-neutral-500">
          <Link href="/admin/coupons" className="font-medium transition-colors hover:text-neutral-950">
            Kupon
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-neutral-300" strokeWidth={2} aria-hidden="true" />
          <span aria-current="page" className="font-semibold text-neutral-950">
            {isEditing ? 'Edit Kupon' : 'Tambah Kupon'}
          </span>
        </nav>
        <PageHeader
          eyebrow="Promosi"
          title={isEditing ? 'Edit Kupon' : 'Tambah Kupon Baru'}
          description="Diskon dihitung server dari subtotal produk. Kuota terpakai saat checkout dan kembali bila pesanan batal."
        >
          <Button variant="secondary" onClick={goBackToList} disabled={busy}>
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Kembali ke Daftar
          </Button>
        </PageHeader>
      </div>

      <Toast feedback={null} error={error} onCloseFeedback={() => {}} onCloseError={() => setError(null)} />

      {loadError ? (
        <Card>
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-50 ring-1 ring-red-100">
              <TriangleAlert className="h-6 w-6 text-red-600" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="mt-4 font-display text-sm font-semibold text-neutral-900">Data tidak dapat dimuat</p>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">{loadError}</p>
            <Link
              href="/admin/coupons"
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 shadow-soft transition-colors hover:border-neutral-950"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Kembali ke Daftar Kupon
            </Link>
          </div>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader
                eyebrow="Promosi"
                title="Informasi Kupon"
                description="Kode yang dimasukkan pembeli dan besar diskonnya."
              />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                <Field
                  label="Kode Kupon *"
                  htmlFor="coupon-code"
                  hint="Huruf, angka, tanda hubung, garis bawah. Disimpan huruf besar."
                >
                  <Input
                    id="coupon-code"
                    required
                    autoFocus={!isEditing}
                    placeholder="Mis. HEMAT10"
                    value={form.code}
                    onChange={(e) => update('code', e.target.value.toUpperCase())}
                    maxLength={50}
                    className="font-mono uppercase"
                  />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Tipe *" htmlFor="coupon-type">
                    <Select
                      id="coupon-type"
                      value={form.type}
                      onChange={(e) => update('type', e.target.value as CouponFormValues['type'])}
                      aria-label="Tipe kupon"
                    >
                      <option value="percent">Persen (%)</option>
                      <option value="fixed">Nominal (Rp)</option>
                    </Select>
                  </Field>
                  <Field
                    label={form.type === 'percent' ? 'Nilai (%) *' : 'Nilai (Rp) *'}
                    htmlFor="coupon-value"
                  >
                    <Input
                      id="coupon-value"
                      type="number"
                      required
                      min={1}
                      max={form.type === 'percent' ? 100 : undefined}
                      value={form.value}
                      onChange={(e) => update('value', e.target.value)}
                      className="tabular-nums"
                    />
                  </Field>
                </div>
                <Field label="Berlaku Untuk" htmlFor="coupon-applies-to">
                  <Select
                    id="coupon-applies-to"
                    value={form.applies_to}
                    onChange={(e) =>
                      update('applies_to', e.target.value as CouponFormValues['applies_to'])
                    }
                    aria-label="Cakupan kupon"
                  >
                    <option value="all">Semua Produk (termasuk rilis)</option>
                    <option value="regular_only">Produk Reguler Saja</option>
                  </Select>
                </Field>
                <Switch
                  checked={form.is_active}
                  onChange={(checked) => update('is_active', checked)}
                  label="Kupon aktif"
                  description="Kupon nonaktif ditolak saat preview dan checkout."
                />
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Syarat"
                title="Syarat & Kuota"
                description="Batas belanja dan jumlah pemakaian. Kosong berarti tanpa batas."
              />
              <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Min. Belanja (Rp)" htmlFor="coupon-min-purchase">
                    <Input
                      id="coupon-min-purchase"
                      type="number"
                      min={0}
                      value={form.min_purchase}
                      onChange={(e) => update('min_purchase', e.target.value)}
                      className="tabular-nums"
                    />
                  </Field>
                  {form.type === 'percent' && (
                    <Field label="Maks. Diskon (Rp)" htmlFor="coupon-max-discount" hint="Kosong = tanpa batas">
                      <Input
                        id="coupon-max-discount"
                        type="number"
                        min={1}
                        value={form.max_discount}
                        onChange={(e) => update('max_discount', e.target.value)}
                        className="tabular-nums"
                      />
                    </Field>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Kuota Total" htmlFor="coupon-quota" hint="Kosong = tanpa batas">
                    <Input
                      id="coupon-quota"
                      type="number"
                      min={1}
                      value={form.quota}
                      onChange={(e) => update('quota', e.target.value)}
                      className="tabular-nums"
                    />
                  </Field>
                  <Field label="Batas / Pengguna" htmlFor="coupon-per-user-limit" hint="Kosong = tanpa batas">
                    <Input
                      id="coupon-per-user-limit"
                      type="number"
                      min={1}
                      value={form.per_user_limit}
                      onChange={(e) => update('per_user_limit', e.target.value)}
                      className="tabular-nums"
                    />
                  </Field>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Jadwal"
                title="Masa Berlaku"
                description="Kosongkan bila kupon berlaku tanpa batas waktu."
              />
              <div className="grid gap-3 px-5 pb-6 pt-5 sm:grid-cols-2 sm:px-6">
                <Field label="Mulai Berlaku" htmlFor="coupon-starts-at">
                  <Input
                    id="coupon-starts-at"
                    type="datetime-local"
                    value={form.starts_at}
                    onChange={(e) => update('starts_at', e.target.value)}
                  />
                </Field>
                <Field label="Berakhir" htmlFor="coupon-expires-at">
                  <Input
                    id="coupon-expires-at"
                    type="datetime-local"
                    value={form.expires_at}
                    onChange={(e) => update('expires_at', e.target.value)}
                  />
                </Field>
              </div>
            </Card>

            <div className="hidden flex-wrap justify-end gap-2 xl:flex">{actionButtons}</div>
          </div>

          <Card className="xl:sticky xl:top-24">
            <CardHeader eyebrow="Ringkasan" title="Pratinjau Kupon" />
            <div className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-brass-300">
                  <TicketPercent className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-mono font-semibold text-neutral-950">
                    {form.code.trim() || 'KODEKUPON'}
                  </div>
                  <div className="truncate text-xs text-neutral-500">
                    Diskon{' '}
                    {Number.isInteger(previewValue) && previewValue > 0
                      ? formatCouponValue({
                          type: form.type,
                          value: previewValue,
                          max_discount:
                            form.type === 'percent' ? optionalInt(form.max_discount) : null,
                        })
                      : '—'}
                  </div>
                </div>
              </div>
              <dl className="space-y-2.5 border-t border-neutral-100 pt-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Status</dt>
                  <dd>
                    <Badge tone={previewStatus.tone}>{previewStatus.label}</Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Cakupan</dt>
                  <dd className="text-right font-medium text-neutral-950">
                    {form.applies_to === 'regular_only' ? 'Reguler Saja' : 'Semua Produk'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Min. belanja</dt>
                  <dd className="font-medium tabular-nums text-neutral-950">
                    {formatRupiah(
                      form.min_purchase.trim() === '' ? 0 : Number(form.min_purchase) || 0,
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Kuota</dt>
                  <dd className="font-medium tabular-nums text-neutral-950">
                    {previewQuota !== null ? `${usedCount}/${previewQuota} terpakai` : 'Tanpa batas'}
                  </dd>
                </div>
                {previewQuota !== null && (
                  <ProgressBar pct={quotaPct} tone={quotaPct >= 100 ? 'danger' : 'dark'} />
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Batas / pengguna</dt>
                  <dd className="font-medium tabular-nums text-neutral-950">
                    {optionalInt(form.per_user_limit) !== null
                      ? `${optionalInt(form.per_user_limit)}×`
                      : 'Tanpa batas'}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="shrink-0 text-neutral-500">Masa berlaku</dt>
                  <dd className="text-right font-medium text-neutral-950">
                    {form.starts_at || form.expires_at ? (
                      <>
                        {form.starts_at ? formatDateTimeID(new Date(form.starts_at).toISOString()) : 'Sekarang'}
                        {' – '}
                        {form.expires_at ? formatDateTimeID(new Date(form.expires_at).toISOString()) : 'Tanpa batas'}
                      </>
                    ) : (
                      'Tanpa batas waktu'
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-neutral-500">Perubahan</dt>
                  <dd className="text-right font-medium text-neutral-950">
                    {isDirty ? 'Belum disimpan' : 'Belum ada perubahan'}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>

          <div className="sticky bottom-3 z-10 flex flex-wrap justify-end gap-2 rounded-2xl border border-neutral-200 bg-white/95 p-3 shadow-premium backdrop-blur xl:hidden">
            {actionButtons}
          </div>
        </form>
      )}

      <ConfirmModal
        open={confirmDiscard}
        title="Buang perubahan?"
        description="Perubahan kupon yang belum disimpan akan hilang."
        confirmLabel="Buang Perubahan"
        onConfirm={() => router.push('/admin/coupons')}
        onClose={() => setConfirmDiscard(false)}
      />
    </AdminShell>
  );
}
