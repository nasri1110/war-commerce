'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Percent,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { downloadOrdersCsv, SALES_STATUSES } from '@/lib/exportCsv';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DashboardSkeleton,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  PasswordInput,
  ProgressBar,
  StatCard,
  Switch,
  Tabs,
  Toast,
} from '@/components/ui';
import type { AuditLogRecord, OwnerAnalytics, StoreSettings, User } from '@/types/api';

type Tab = 'analytics' | 'admins' | 'audit' | 'settings';

const WAR_EVENT_STATUS_LABEL: Record<string, string> = {
  scheduled: 'Terjadwal',
  active: 'Aktif',
  ended: 'Berakhir',
  draft: 'Draf',
};

/** Ubah FQCN model (App\Models\Order) menjadi nama objek yang mudah dibaca owner. */
function formatAuditSubject(subjectType: string): string {
  const short = subjectType.split('\\').pop() ?? subjectType;
  const labels: Record<string, string> = {
    Order: 'Pesanan',
    Product: 'Produk',
    Coupon: 'Kupon',
    User: 'Pengguna',
    WarEvent: 'Event Rilis',
    Category: 'Kategori',
    Review: 'Ulasan',
  };
  return labels[short] ?? short;
}

export default function OwnerDashboardPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('analytics');

  const [analytics, setAnalytics] = useState<OwnerAnalytics | null>(null);
  const [admins, setAdmins] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPerPage, setAuditPerPage] = useState(25);
  const [auditMeta, setAuditMeta] = useState<PaginationMeta | null>(null);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '', phone: '', password: '' });
  // Rentang tanggal export penjualan (default: bulan berjalan).
  const [salesDateFrom, setSalesDateFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [salesDateTo, setSalesDateTo] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [exportingSales, setExportingSales] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Penjaga double-submit untuk mutasi (buat admin, toggle aktif, simpan pengaturan).
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const withBusy = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Respons lama (ganti halaman audit cepat-cepat) tidak boleh
  // menimpa data yang lebih baru.
  const loadRequestRef = useRef(0);

  const loadOwnerData = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    try {
      const [anaRes, admRes, logRes, setRes] = await Promise.all([
        apiFetch<OwnerAnalytics>('/owner/analytics'),
        apiFetch<User[]>('/owner/admins'),
        apiFetch<{ data: AuditLogRecord[] }>(`/owner/audit-logs?page=${auditPage}&per_page=${auditPerPage}`),
        apiFetch<StoreSettings>('/owner/settings'),
      ]);
      if (loadRequestRef.current !== requestId) return;
      setAnalytics(anaRes.data);
      setAdmins(admRes.data);
      setLogs(logRes.data.data || []);
      setAuditMeta(logRes.meta.pagination ?? null);
      setSettings(setRes.data);
    } catch (err) {
      if (loadRequestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat dashboard Owner.');
    }
  }, [auditPage, auditPerPage]);

  useEffect(() => {
    if (!isLoading) {
      if (!user || user.role !== 'owner') {
        router.push('/');
        return;
      }
      loadOwnerData();
    }
  }, [user, isLoading, router, loadOwnerData]);

  const handleCreateAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    return withBusy(async () => {
      setError(null);
      setFeedback(null);
      try {
        await apiFetch('/owner/admins', { method: 'POST', body: JSON.stringify(newAdmin) });
        setNewAdmin({ name: '', email: '', phone: '', password: '' });
        setFeedback('Akun Admin baru berhasil dibuat.');
        await loadOwnerData();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal membuat akun Admin.');
      }
    });
  };

  const handleToggleAdmin = (id: number) =>
    withBusy(async () => {
      setError(null);
      setFeedback(null);
      try {
        await apiFetch(`/owner/admins/${id}/toggle-active`, { method: 'PATCH' });
        setFeedback('Status aktif Admin diperbarui.');
        await loadOwnerData();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal mengubah status Admin.');
      }
    });

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    return withBusy(async () => {
      setError(null);
      setFeedback(null);
      try {
        const res = await apiFetch<StoreSettings>('/owner/settings', {
          method: 'PUT',
          body: JSON.stringify(settings),
        });
        setSettings(res.data);
        setFeedback('Pengaturan toko berhasil disimpan.');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.');
      }
    });
  };

  // Export penjualan = order lunas (paid/processing/shipped/completed),
  // definisi yang sama dengan omzet terkonfirmasi di analitik.
  const handleExportSales = async () => {
    if (exportingSales) return;
    setError(null);
    setFeedback(null);
    setExportingSales(true);
    try {
      const filename = await downloadOrdersCsv({
        statuses: SALES_STATUSES,
        date_from: salesDateFrom || undefined,
        date_to: salesDateTo || undefined,
      });
      setFeedback(`CSV penjualan berhasil diunduh (${filename}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengunduh CSV penjualan.');
    } finally {
      setExportingSales(false);
    }
  };

  if (isLoading || !user) return <DashboardSkeleton stats />;

  const maxPaymentAmount = analytics
    ? Math.max(0, ...analytics.payment_breakdown.map((pm) => Number(pm.total_amount)))
    : 0;

  return (
    <div className="animate-fade-up space-y-8">
      <PageHeader
        eyebrow="Eksekutif"
        title="Dashboard Owner"
        description="Ringkasan penjualan, tim operasional, jejak audit, dan aturan toko WarDrop."
      >
        <Tabs
          ariaLabel="Bagian dashboard owner"
          active={tab}
          onChange={setTab}
          items={[
            { id: 'analytics', label: 'Analitik & Omzet' },
            { id: 'admins', label: 'Kelola Admin', count: admins.length },
            { id: 'audit', label: 'Audit Log', count: auditMeta?.total ?? logs.length },
            { id: 'settings', label: 'Pengaturan Toko' },
          ]}
        />
      </PageHeader>

      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />

      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              dark
              icon={Wallet}
              label="Omzet Terkonfirmasi"
              value={formatRupiah(analytics.summary.paid_revenue)}
              sublabel={`${formatRupiah(analytics.summary.pending_revenue)} menunggu pembayaran`}
            />
            <StatCard
              icon={ReceiptText}
              label="Order Lunas / Total"
              value={`${analytics.summary.paid_orders} / ${analytics.summary.total_orders}`}
              sublabel={`${analytics.summary.expired_orders} kedaluwarsa • ${analytics.summary.cancelled_orders} dibatalkan`}
            />
            <StatCard
              icon={Percent}
              label="Tingkat Konversi"
              value={`${analytics.summary.conversion_rate_percent}%`}
              sublabel="Order lunas dari seluruh order masuk"
            />
            <StatCard
              icon={Users}
              label="Customer Terdaftar"
              value={`${analytics.summary.registered_customers}`}
              sublabel="Akun pembeli terverifikasi di WarDrop"
            />
          </div>

          <Card>
            <CardHeader
              eyebrow="Laporan"
              title="Export Penjualan"
              description="Unduh CSV order lunas (paid, processing, shipped, completed) untuk pembukuan."
            />
            <div className="flex flex-wrap items-end gap-3 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Dari Tanggal">
                <Input
                  type="date"
                  value={salesDateFrom}
                  onChange={(e) => setSalesDateFrom(e.target.value)}
                  className="w-44"
                />
              </Field>
              <Field label="Sampai Tanggal">
                <Input
                  type="date"
                  value={salesDateTo}
                  onChange={(e) => setSalesDateTo(e.target.value)}
                  className="w-44"
                />
              </Field>
              <Button onClick={handleExportSales} disabled={exportingSales}>
                <Download className="h-4 w-4" strokeWidth={2} />
                {exportingSales ? 'Mengunduh...' : 'Export Penjualan (CSV)'}
              </Button>
            </div>
          </Card>

          <div className="grid items-start gap-6 md:grid-cols-2">
            <Card>
              <CardHeader
                eyebrow="Pembayaran"
                title="Breakdown Metode Pembayaran"
                description="Kontribusi tiap metode terhadap omzet lunas."
              />
              <div className="space-y-3 px-5 pb-6 pt-5 sm:px-6">
                {analytics.payment_breakdown.length === 0 ? (
                  <EmptyState
                    icon={Wallet}
                    title="Belum ada transaksi lunas"
                    description="Begitu order pertama lunas, rincian per metode pembayaran tampil di sini."
                    className="py-8"
                  />
                ) : (
                  analytics.payment_breakdown.map((pm) => {
                    const share = maxPaymentAmount > 0 ? Math.round((Number(pm.total_amount) / maxPaymentAmount) * 100) : 0;
                    return (
                      <div key={pm.payment_method} className="rounded-2xl border border-neutral-100 bg-stone-50/80 px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold uppercase tracking-wide text-neutral-950">
                            {pm.payment_method}
                          </span>
                          <span className="text-xs tabular-nums text-neutral-500">
                            {pm.total_orders} order •{' '}
                            <strong className="font-semibold text-neutral-950">{formatRupiah(Number(pm.total_amount))}</strong>
                          </span>
                        </div>
                        <ProgressBar pct={share} tone="brass" className="mt-3" />
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                eyebrow="Rilis Terbatas"
                title="Penyerapan Stok Rilis"
                description="Sisa kuota stok pada setiap event rilis."
              />
              <div className="space-y-3 px-5 pb-6 pt-5 sm:px-6">
                {analytics.war_events.length === 0 ? (
                  <EmptyState
                    icon={Zap}
                    title="Belum ada event rilis"
                    description="Event rilis yang dijadwalkan admin akan terpantau penyerapan stoknya di sini."
                    className="py-8"
                  />
                ) : (
                  analytics.war_events.map((ev) => {
                    const pct =
                      ev.total_allocated_stock > 0
                        ? Math.round((ev.total_remaining_stock / ev.total_allocated_stock) * 100)
                        : 0;
                    return (
                      <div key={ev.id} className="rounded-2xl border border-neutral-100 bg-stone-50/80 px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-neutral-950">{ev.title}</span>
                          <Badge tone={ev.status === 'active' ? 'success' : ev.status === 'scheduled' ? 'info' : 'neutral'}>
                            {WAR_EVENT_STATUS_LABEL[ev.status] ?? ev.status}
                          </Badge>
                        </div>
                        <div className="mt-2.5 flex items-center gap-3">
                          <ProgressBar pct={pct} tone={pct <= 15 ? 'danger' : 'dark'} className="flex-1" />
                          <span className="text-[11px] font-medium tabular-nums text-neutral-500">
                            Sisa {ev.total_remaining_stock} / {ev.total_allocated_stock} ({pct}%)
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'admins' && (
        <div className="grid items-start gap-6 md:grid-cols-3">
          <Card className="md:sticky md:top-24">
            <CardHeader eyebrow="Tim Operasional" title="Buat Akun Admin Baru" description="Admin mengelola pesanan, produk, dan rilis." />
            <form onSubmit={handleCreateAdmin} className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Nama Staf Admin">
                <Input
                  required
                  placeholder="Nama lengkap staf"
                  value={newAdmin.name}
                  onChange={(e) => setNewAdmin({ ...newAdmin, name: e.target.value })}
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  required
                  placeholder="admin@wardrop.id"
                  value={newAdmin.email}
                  onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })}
                />
              </Field>
              <Field label="No. Telepon">
                <Input
                  required
                  placeholder="08xxxxxxxxxx"
                  value={newAdmin.phone}
                  onChange={(e) => setNewAdmin({ ...newAdmin, phone: e.target.value })}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Password" hint="Minimal 8 karakter, mengandung angka dan huruf kapital.">
                <PasswordInput
                  required
                  placeholder="Password (min 8 char + angka + kapital)"
                  value={newAdmin.password}
                  onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
                />
              </Field>
              <Button type="submit" disabled={busy} className="w-full">
                <UserPlus className="h-4 w-4" strokeWidth={2} />
                {busy ? 'Menyimpan...' : 'Tambah Admin'}
              </Button>
            </form>
          </Card>

          <Card className="md:col-span-2">
            <CardHeader eyebrow="Akses" title="Daftar Admin" description={`${admins.length} akun admin terdaftar.`} />
            <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
              {admins.length === 0 && (
                <EmptyState
                  icon={ShieldCheck}
                  title="Belum ada admin"
                  description="Buat akun admin pertama lewat formulir di samping untuk membagi tugas operasional."
                />
              )}
              {admins.map((adm) => (
                <div key={adm.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300">
                      {adm.name.slice(0, 2)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-neutral-950">{adm.name}</span>
                        <Badge tone={adm.is_active ? 'success' : 'neutral'}>{adm.is_active ? 'Aktif' : 'Nonaktif'}</Badge>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-neutral-500">
                        {adm.email} • <span className="tabular-nums">{adm.phone}</span>
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={adm.is_active ? 'dangerSoft' : 'successSoft'}
                    onClick={() => handleToggleAdmin(adm.id)}
                    disabled={busy}
                  >
                    {adm.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'audit' && (
        <Card>
          <CardHeader
            eyebrow="Jejak Aktivitas"
            title="Audit Log"
            description="Rekam tindakan admin & owner untuk keperluan penelusuran."
          />
          <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
            {logs.length === 0 && (
              <EmptyState
                icon={ScrollText}
                title="Belum ada aktivitas tercatat"
                description="Setiap tindakan penting di panel akan terekam di sini."
              />
            )}
            {logs.map((log) => (
              <div key={log.id} className="px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-lg border border-neutral-200 bg-stone-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-neutral-900">
                    {log.action}
                  </span>
                  <span className="text-xs tabular-nums text-neutral-500">{formatDateTimeID(log.created_at)}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                  Actor: <span className="font-medium text-neutral-900">{log.actor ? `${log.actor.name} (${log.actor.role})` : 'System'}</span>
                  {' • '}Objek: <span className="font-mono">{formatAuditSubject(log.subject_type)} #{log.subject_id || '-'}</span>
                  {' • '}IP: <span className="font-mono">{log.ip_address || '-'}</span>
                </p>
              </div>
            ))}
          </div>
          <Pagination
            meta={auditMeta}
            onPageChange={setAuditPage}
            onPerPageChange={(n) => {
              setAuditPerPage(n);
              setAuditPage(1);
            }}
            itemLabel="catatan audit"
            disabled={busy}
          />
        </Card>
      )}

      {tab === 'settings' && settings && (
        <Card className="max-w-2xl">
          <CardHeader
            eyebrow="Konfigurasi"
            title="Aturan Toko & Rilis"
            description="Metode pembayaran, batas pembayaran, kebijakan COD, dan tarif dasar yang berlaku di seluruh WarDrop."
          />
          <form onSubmit={handleSaveSettings} className="space-y-5 px-5 pb-6 pt-5 sm:px-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Nama Toko (Pengirim Label)" hint="Tampil sebagai pengirim pada label kirim.">
                <Input
                  value={settings.store_name ?? ''}
                  onChange={(e) => setSettings({ ...settings, store_name: e.target.value })}
                  placeholder="Mis. WarDrop Official"
                />
              </Field>
              <Field label="Alamat Toko (Pengirim Label)" hint="Alamat pengirim pada label kirim.">
                <Input
                  value={settings.store_address ?? ''}
                  onChange={(e) => setSettings({ ...settings, store_address: e.target.value })}
                  placeholder="Mis. Jl. Merdeka No. 10, Bandung"
                />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Batas Waktu Bayar QRIS/VA (Menit)" hint="Order kedaluwarsa otomatis setelah batas ini.">
                <Input
                  type="number"
                  value={settings.payment_timeout_minutes}
                  onChange={(e) => setSettings({ ...settings, payment_timeout_minutes: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Maksimal Nominal COD (Rupiah)" hint="Order di atas nominal ini tidak bisa COD.">
                <Input
                  type="number"
                  value={settings.cod_max_amount}
                  onChange={(e) => setSettings({ ...settings, cod_max_amount: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Biaya Layanan VA Flat (Rupiah)">
                <Input
                  type="number"
                  value={settings.service_fee_va_flat}
                  onChange={(e) => setSettings({ ...settings, service_fee_va_flat: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Tarif Dasar Ongkir per Kg (Rupiah)">
                <Input
                  type="number"
                  value={settings.default_shipping_flat_rate}
                  onChange={(e) => setSettings({ ...settings, default_shipping_flat_rate: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
              <Field label="Ambang Peringatan Stok Menipis" hint="Varian dengan stok segini atau kurang memicu peringatan ke admin & owner. Isi 0 untuk menonaktifkan.">
                <Input
                  type="number"
                  min={0}
                  max={1000}
                  value={settings.low_stock_threshold ?? 5}
                  onChange={(e) => setSettings({ ...settings, low_stock_threshold: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
                Metode Pembayaran di Checkout
              </p>
              <Switch
                checked={settings.payment_qris_enabled ?? true}
                onChange={(checked) => setSettings({ ...settings, payment_qris_enabled: checked })}
                label="Aktifkan QRIS"
                description="Pembayaran QRIS instan lewat payment gateway."
              />
              <Switch
                checked={settings.payment_va_enabled ?? true}
                onChange={(checked) => setSettings({ ...settings, payment_va_enabled: checked })}
                label="Aktifkan Virtual Account"
                description="Pembayaran Virtual Account bank lewat payment gateway."
              />
              <Switch
                checked={settings.payment_manual_transfer_enabled ?? false}
                onChange={(checked) => setSettings({ ...settings, payment_manual_transfer_enabled: checked })}
                label="Aktifkan Transfer Manual"
                description="Pembeli transfer ke rekening toko lalu upload bukti; admin memverifikasi sebelum pesanan lunas. Untuk klien siswa disarankan Transfer Manual + COD aktif (tanpa biaya gateway)."
              />
              <Switch
                checked={settings.payment_cod_enabled ?? true}
                onChange={(checked) => setSettings({ ...settings, payment_cod_enabled: checked })}
                label="Aktifkan COD (Bayar di Tempat)"
                description="Metode COD tampil di checkout (tetap mengikuti kebijakan COD di bawah)."
              />
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Nama Bank Transfer Manual" hint="Tampil ke pembeli pada instruksi Transfer Manual.">
                <Input
                  value={settings.manual_bank_name ?? ''}
                  onChange={(e) => setSettings({ ...settings, manual_bank_name: e.target.value })}
                  placeholder="Mis. BCA / DANA / SeaBank"
                />
              </Field>
              <Field label="Nomor Rekening Transfer Manual" hint="Nomor rekening/e-wallet toko tujuan transfer.">
                <Input
                  value={settings.manual_bank_account_number ?? ''}
                  onChange={(e) => setSettings({ ...settings, manual_bank_account_number: e.target.value })}
                  placeholder="Mis. 1234567890"
                  className="tabular-nums"
                />
              </Field>
              <Field label="Atas Nama Rekening" hint="Nama pemilik rekening tujuan transfer.">
                <Input
                  value={settings.manual_bank_account_holder ?? ''}
                  onChange={(e) => setSettings({ ...settings, manual_bank_account_holder: e.target.value })}
                  placeholder="Mis. WarDrop Official"
                />
              </Field>
              <Field label="Batas Waktu Bayar Transfer Manual (Menit)" hint="Batas transfer + upload bukti sebelum pesanan kedaluwarsa.">
                <Input
                  type="number"
                  min={1}
                  value={settings.manual_transfer_timeout_minutes ?? 1440}
                  onChange={(e) => setSettings({ ...settings, manual_transfer_timeout_minutes: Number(e.target.value) })}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <div className="space-y-3">
              <Switch
                checked={settings.cod_enabled_global}
                onChange={(checked) => setSettings({ ...settings, cod_enabled_global: checked })}
                label="Aktifkan metode COD secara global"
                description="Pembeli dapat membayar di tempat untuk order reguler."
              />
              <Switch
                checked={settings.cod_allowed_during_war}
                onChange={(checked) => setSettings({ ...settings, cod_allowed_during_war: checked })}
                label="Izinkan COD saat Rilis Terbatas"
                description="Berlaku bila event rilis juga mengizinkan COD."
              />
              <Switch
                checked={settings.require_phone_verification_for_war}
                onChange={(checked) => setSettings({ ...settings, require_phone_verification_for_war: checked })}
                label="Wajibkan Verifikasi Nomor HP untuk Rilis Terbatas"
                description="Pembeli harus memverifikasi nomor HP via OTP sebelum checkout item rilis. Nonaktif secara default; checkout katalog reguler tidak terpengaruh."
              />
            </div>

            <div className="flex justify-end border-t border-neutral-100 pt-5">
              <Button type="submit" disabled={busy}>
                {busy ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
