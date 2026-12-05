'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { PhoneVerification } from '@/components/PhoneVerification';
import { StoreCreditSection } from '@/components/StoreCreditSection';
import { useAuth } from '@/context/AuthContext';
import type { UserAddress } from '@/types/api';

export default function ProfilePage() {
  const { user, refreshMe, isLoading } = useAuth();
  const router = useRouter();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [passwords, setPasswords] = useState({ current_password: '', password: '', password_confirmation: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiFetch<UserAddress[]>('/addresses');
      setAddresses(res.data);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Gagal memuat daftar alamat.');
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      setName(user.name);
      setPhone(user.phone || '');
      loadAddresses();
    }
  }, [user, isLoading, router, loadAddresses]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch('/me', { method: 'PUT', body: JSON.stringify({ name, phone }) });
      await refreshMe();
      setMsg('Profil berhasil diperbarui.');
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Gagal memperbarui profil.');
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch('/me/password', { method: 'PUT', body: JSON.stringify(passwords) });
      setPasswords({ current_password: '', password: '', password_confirmation: '' });
      setMsg('Password berhasil diubah.');
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Gagal mengganti password.');
    }
  };

  const handleDeleteAddress = async (id: number) => {
    if (deletingId !== null) return;
    setDeletingId(id);
    setErr(null);
    try {
      await apiFetch(`/addresses/${id}`, { method: 'DELETE' });
      await loadAddresses();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Gagal menghapus alamat.');
    } finally {
      setDeletingId(null);
    }
  };

  if (isLoading) {
    return <div className="h-48 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  if (!user) return null;

  return (
    <div className="space-y-6">
      <div className="border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Profil & Buku Alamat</h1>
      </div>

      {msg && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{msg}</div>}
      {err && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</div>}

      <div className="grid gap-6 md:grid-cols-2">
        <form onSubmit={handleSaveProfile} className="rounded-md border border-neutral-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-900">
            Informasi Akun ({user.role_label})
          </h2>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama" aria-label="Nama"
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="No. Telepon" aria-label="Nomor telepon"
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
          />
          <div className="text-xs text-neutral-500">
            Status COD: {user.is_cod_blocked ? `Dibatasi (${user.cod_blocked_reason})` : 'Aktif'}
          </div>
          <button type="submit" className="rounded bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800">
            Simpan Profil
          </button>
        </form>

        <form onSubmit={handleSavePassword} className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-900">Ganti Password</h2>
          <input
            type="password"
            required
            placeholder="Password Saat Ini" aria-label="Password saat ini"
            value={passwords.current_password}
            onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
          />
          <input
            type="password"
            required
            placeholder="Password Baru" aria-label="Password baru"
            value={passwords.password}
            onChange={(e) => setPasswords({ ...passwords, password: e.target.value })}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
          />
          <input
            type="password"
            required
            placeholder="Konfirmasi Password Baru" aria-label="Konfirmasi password baru"
            value={passwords.password_confirmation}
            onChange={(e) => setPasswords({ ...passwords, password_confirmation: e.target.value })}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
          />
          <button type="submit" className="rounded border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-900 hover:border-neutral-900">
            Perbarui Password
          </button>
        </form>
      </div>

      <StoreCreditSection />

      <section className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
          <ShieldCheck className="h-4 w-4" /> Verifikasi Nomor HP
        </h2>
        {user.phone_verified ? (
          <p className="text-sm text-neutral-600">
            Nomor HP <strong className="text-neutral-900">{user.phone}</strong> sudah terverifikasi.
            Bila Anda mengganti nomor HP di atas dan menyimpannya, nomor baru perlu diverifikasi ulang.
          </p>
        ) : (
          <>
            <p className="text-sm text-neutral-600">
              Nomor HP Anda belum terverifikasi. Verifikasi diperlukan untuk mengikuti rilis terbatas tertentu.
              Kode dikirim ke nomor yang tersimpan — bila baru mengganti nomor, simpan profil terlebih dahulu.
            </p>
            <PhoneVerification phone={user.phone} />
          </>
        )}
      </section>

      <section className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
        <h2 className="text-sm font-semibold text-neutral-900">Daftar Alamat Tersimpan</h2>
        {addresses.length === 0 ? (
          <p className="text-sm text-neutral-500">Belum ada alamat tersimpan (tambahkan saat checkout).</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {addresses.map((addr) => (
              <div key={addr.id} className="flex justify-between rounded border border-neutral-200 bg-stone-50 p-4">
                <div className="text-sm">
                  <span className="text-[10px] font-semibold text-neutral-500">
                    {addr.label} {addr.is_default ? '• Utama' : ''}
                  </span>
                  <div className="mt-0.5 font-semibold text-neutral-950">{addr.recipient_name}</div>
                  <div className="text-xs text-neutral-500">{addr.phone}</div>
                  <div className="mt-1 text-xs text-neutral-600">
                    {addr.full_address}, {addr.district}, {addr.city}, {addr.province}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deletingId === addr.id}
                  onClick={() => handleDeleteAddress(addr.id)}
                  className="h-fit p-1.5 text-neutral-400 hover:text-red-700 disabled:opacity-40"
                  aria-label={`Hapus alamat ${addr.label}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
