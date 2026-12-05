'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import type { AuditLogRecord, OwnerAnalytics, StoreSettings, User } from '@/types/api';

type Tab = 'analytics' | 'admins' | 'audit' | 'settings';

export default function OwnerDashboardPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('analytics');

  const [analytics, setAnalytics] = useState<OwnerAnalytics | null>(null);
  const [admins, setAdmins] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '', phone: '', password: '' });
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

  const loadOwnerData = useCallback(async () => {
    try {
      const [anaRes, admRes, logRes, setRes] = await Promise.all([
        apiFetch<OwnerAnalytics>('/owner/analytics'),
        apiFetch<User[]>('/owner/admins'),
        apiFetch<{ data: AuditLogRecord[] }>('/owner/audit-logs'),
        apiFetch<StoreSettings>('/owner/settings'),
      ]);
      setAnalytics(anaRes.data);
      setAdmins(admRes.data);
      setLogs(logRes.data.data || []);
      setSettings(setRes.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat dashboard Owner.');
    }
  }, []);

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

  if (isLoading || !user) return <div className="h-48 animate-pulse rounded-md bg-neutral-200/70" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">Eksekutif</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">Dashboard Owner</h1>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-md border border-neutral-200 bg-white p-1">
          {[
            { id: 'analytics', label: 'Analitik & Omzet' },
            { id: 'admins', label: 'Kelola Admin' },
            { id: 'audit', label: 'Audit Log' },
            { id: 'settings', label: 'Pengaturan Toko' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as Tab)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t.id ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{feedback}</div>}
      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}

      {tab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-neutral-200 bg-white p-5">
              <div className="text-xs text-neutral-500">Omzet Terkonfirmasi</div>
              <div className="mt-1.5 text-2xl font-bold tabular-nums text-neutral-950">
                {formatRupiah(analytics.summary.paid_revenue)}
              </div>
            </div>
            <div className="rounded-md border border-neutral-200 bg-white p-5">
              <div className="text-xs text-neutral-500">Order Lunas / Total</div>
              <div className="mt-1.5 text-2xl font-bold tabular-nums text-neutral-950">
                {analytics.summary.paid_orders} / {analytics.summary.total_orders}
              </div>
            </div>
            <div className="rounded-md border border-neutral-200 bg-white p-5">
              <div className="text-xs text-neutral-500">Conversion Rate</div>
              <div className="mt-1.5 text-2xl font-bold tabular-nums text-neutral-950">
                {analytics.summary.conversion_rate_percent}%
              </div>
            </div>
            <div className="rounded-md border border-neutral-200 bg-white p-5">
              <div className="text-xs text-neutral-500">Customer Terdaftar</div>
              <div className="mt-1.5 text-2xl font-bold tabular-nums text-neutral-950">
                {analytics.summary.registered_customers}
              </div>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-neutral-950">Breakdown Metode Pembayaran</h2>
              {analytics.payment_breakdown.length === 0 ? (
                <p className="text-sm text-neutral-500">Belum ada transaksi lunas.</p>
              ) : (
                analytics.payment_breakdown.map((pm) => (
                  <div key={pm.payment_method} className="flex flex-wrap justify-between gap-2 rounded border border-neutral-200 bg-stone-50 p-3 text-sm">
                    <span className="font-semibold uppercase text-neutral-900">{pm.payment_method}</span>
                    <span className="tabular-nums text-neutral-700">
                      {pm.total_orders} order • <strong className="text-neutral-950">{formatRupiah(Number(pm.total_amount))}</strong>
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-neutral-950">Penyerapan Stok Rilis</h2>
              {analytics.war_events.map((ev) => (
                <div key={ev.id} className="rounded border border-neutral-200 bg-stone-50 p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium text-neutral-950">{ev.title}</span>
                    <span className="text-[11px] font-semibold uppercase text-neutral-500">{ev.status}</span>
                  </div>
                  <div className="mt-1 text-xs text-neutral-500">
                    Sisa stok: {ev.total_remaining_stock} / {ev.total_allocated_stock}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'admins' && (
        <div className="grid gap-6 md:grid-cols-3">
          <form onSubmit={handleCreateAdmin} className="h-fit rounded-md border border-neutral-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-950">Buat Akun Admin Baru</h2>
            <input
              required
              placeholder="Nama Staf Admin"
              value={newAdmin.name}
              onChange={(e) => setNewAdmin({ ...newAdmin, name: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <input
              type="email"
              required
              placeholder="Email"
              value={newAdmin.email}
              onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <input
              required
              placeholder="No. Telepon"
              value={newAdmin.phone}
              onChange={(e) => setNewAdmin({ ...newAdmin, phone: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <input
              type="password"
              required
              placeholder="Password (min 8 char + angka + kapital)"
              value={newAdmin.password}
              onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <button type="submit" disabled={busy} className="w-full rounded bg-neutral-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Menyimpan...' : 'Tambah Admin'}
            </button>
          </form>

          <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white md:col-span-2">
            {admins.map((adm) => (
              <div key={adm.id} className="flex items-center justify-between p-4">
                <div>
                  <div className="font-semibold text-neutral-950">{adm.name}</div>
                  <div className="text-xs text-neutral-500">
                    {adm.email} • {adm.phone}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleAdmin(adm.id)}
                  disabled={busy}
                  className={`rounded border px-3 py-1.5 text-xs font-medium ${
                    adm.is_active ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {adm.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
          {logs.map((log) => (
            <div key={log.id} className="p-4 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-mono font-semibold text-neutral-950">{log.action}</span>
                <span className="text-neutral-500">{formatDateTimeID(log.created_at)}</span>
              </div>
              <div className="mt-1 text-neutral-600">
                Actor: {log.actor ? `${log.actor.name} (${log.actor.role})` : 'System'} • Subject: {log.subject_type} #
                {log.subject_id || '-'} • IP: {log.ip_address || '-'}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'settings' && settings && (
        <form onSubmit={handleSaveSettings} className="max-w-xl rounded-md border border-neutral-200 bg-white p-6 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-950">Konfigurasi Aturan Toko & Rilis</h2>

          <label className="block text-xs text-neutral-600">
            Batas Waktu Bayar QRIS/VA (Menit)
            <input
              type="number"
              value={settings.payment_timeout_minutes}
              onChange={(e) => setSettings({ ...settings, payment_timeout_minutes: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
          </label>

          <label className="block text-xs text-neutral-600">
            Maksimal Nominal COD (Rupiah)
            <input
              type="number"
              value={settings.cod_max_amount}
              onChange={(e) => setSettings({ ...settings, cod_max_amount: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
          </label>

          <label className="block text-xs text-neutral-600">
            Biaya Layanan VA Flat (Rupiah)
            <input
              type="number"
              value={settings.service_fee_va_flat}
              onChange={(e) => setSettings({ ...settings, service_fee_va_flat: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
          </label>

          <label className="block text-xs text-neutral-600">
            Tarif Dasar Ongkir per Kg (Rupiah)
            <input
              type="number"
              value={settings.default_shipping_flat_rate}
              onChange={(e) => setSettings({ ...settings, default_shipping_flat_rate: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
          </label>

          <div className="space-y-2 text-sm text-neutral-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.cod_enabled_global}
                onChange={(e) => setSettings({ ...settings, cod_enabled_global: e.target.checked })}
              />
              Aktifkan metode COD secara global
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.cod_allowed_during_war}
                onChange={(e) => setSettings({ ...settings, cod_allowed_during_war: e.target.checked })}
              />
              Izinkan COD saat sesi Rilis Terbatas (jika event mengizinkan)
            </label>
          </div>

          <button type="submit" disabled={busy} className="rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50">
            {busy ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </form>
      )}
    </div>
  );
}
