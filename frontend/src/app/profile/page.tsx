'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { Badge, Button, ConfirmModal, Field, Input, PasswordInput, Toast } from '@/components/ui';
import { AddressForm, type AddressFormValues } from '@/components/AddressForm';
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
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<number | null>(null);
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressFeedback, setAddressFeedback] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressToDelete, setAddressToDelete] = useState<UserAddress | null>(null);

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

  const startAddAddress = () => {
    setAddressError(null);
    setAddressFeedback(null);
    setEditingAddressId(null);
    setShowAddressForm(true);
  };

  const startEditAddress = (addr: UserAddress) => {
    setAddressError(null);
    setAddressFeedback(null);
    setEditingAddressId(addr.id);
    setShowAddressForm(true);
  };

  const cancelAddressForm = () => {
    setShowAddressForm(false);
    setEditingAddressId(null);
  };

  const handleSubmitAddress = async (values: AddressFormValues) => {
    if (addressBusy) return;
    setAddressBusy(true);
    setAddressError(null);
    setAddressFeedback(null);
    try {
      if (editingAddressId !== null) {
        await apiFetch(`/addresses/${editingAddressId}`, {
          method: 'PUT',
          body: JSON.stringify(values),
        });
        setAddressFeedback('Alamat berhasil diperbarui.');
      } else {
        await apiFetch('/addresses', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        setAddressFeedback('Alamat berhasil ditambahkan.');
      }
      cancelAddressForm();
      await loadAddresses();
    } catch (e2) {
      setAddressError(e2 instanceof ApiError ? e2.message : 'Gagal menyimpan alamat.');
    } finally {
      setAddressBusy(false);
    }
  };

  const confirmDeleteAddress = async () => {
    const target = addressToDelete;
    if (!target || deletingId !== null) return;
    setDeletingId(target.id);
    setAddressError(null);
    setAddressFeedback(null);
    try {
      await apiFetch(`/addresses/${target.id}`, { method: 'DELETE' });
      if (editingAddressId === target.id) cancelAddressForm();
      setAddressToDelete(null);
      setAddressFeedback('Alamat berhasil dihapus.');
      await loadAddresses();
    } catch (e2) {
      setAddressError(e2 instanceof ApiError ? e2.message : 'Gagal menghapus alamat.');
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
          <Field label="Nama" htmlFor="profile-name">
            <Input
              id="profile-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama lengkap"
              autoComplete="name"
            />
          </Field>
          <Field label="Nomor Telepon" htmlFor="profile-phone">
            <Input
              id="profile-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mis. 081234567890"
              autoComplete="tel"
              inputMode="tel"
            />
          </Field>
          <div className="text-xs text-neutral-500">
            Status COD: {user.is_cod_blocked ? `Dibatasi (${user.cod_blocked_reason})` : 'Aktif'}
          </div>
          <button type="submit" className="rounded bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800">
            Simpan Profil
          </button>
        </form>

        <form onSubmit={handleSavePassword} className="rounded-md border border-neutral-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-900">Ganti Password</h2>
          <Field label="Password Saat Ini" htmlFor="profile-current-password">
            <PasswordInput
              id="profile-current-password"
              required
              placeholder="Password saat ini"
              autoComplete="current-password"
              value={passwords.current_password}
              onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })}
            />
          </Field>
          <Field label="Password Baru" htmlFor="profile-new-password">
            <PasswordInput
              id="profile-new-password"
              required
              placeholder="Password baru"
              autoComplete="new-password"
              value={passwords.password}
              onChange={(e) => setPasswords({ ...passwords, password: e.target.value })}
            />
          </Field>
          <Field label="Konfirmasi Password Baru" htmlFor="profile-confirm-password">
            <PasswordInput
              id="profile-confirm-password"
              required
              placeholder="Ulangi password baru"
              autoComplete="new-password"
              value={passwords.password_confirmation}
              onChange={(e) => setPasswords({ ...passwords, password_confirmation: e.target.value })}
            />
          </Field>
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
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-neutral-900">Daftar Alamat Tersimpan</h2>
          {!showAddressForm && (
            <Button size="sm" onClick={startAddAddress}>
              <Plus className="h-3.5 w-3.5" strokeWidth={2} /> Tambah Alamat
            </Button>
          )}
        </div>

        {showAddressForm && (
          <div className="rounded-xl border border-neutral-200 bg-stone-50 p-4">
            <h3 className="mb-3 text-sm font-semibold text-neutral-900">
              {editingAddressId !== null ? 'Edit Alamat' : 'Tambah Alamat Baru'}
            </h3>
            <AddressForm
              key={editingAddressId ?? 'new'}
              idPrefix="profile-address"
              initialValues={
                editingAddressId !== null
                  ? (() => {
                      const addr = addresses.find((a) => a.id === editingAddressId);
                      return addr
                        ? {
                            label: addr.label,
                            recipient_name: addr.recipient_name,
                            phone: addr.phone,
                            province: addr.province,
                            city: addr.city,
                            district: addr.district,
                            postal_code: addr.postal_code,
                            full_address: addr.full_address,
                            is_default: addr.is_default,
                          }
                        : undefined;
                    })()
                  : undefined
              }
              onSubmit={handleSubmitAddress}
              onCancel={cancelAddressForm}
              submitLabel={editingAddressId !== null ? 'Simpan Perubahan' : 'Simpan Alamat'}
              busy={addressBusy}
            />
          </div>
        )}

        {addresses.length === 0 ? (
          <p className="text-sm text-neutral-500">
            Belum ada alamat tersimpan. Tambahkan alamat pertama Anda di sini atau saat checkout.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {addresses.map((addr) => (
              <div key={addr.id} className="flex justify-between gap-3 rounded border border-neutral-200 bg-stone-50 p-4">
                <div className="min-w-0 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold text-neutral-500">{addr.label}</span>
                    {addr.is_default && <Badge tone="dark">Utama</Badge>}
                  </div>
                  <div className="mt-0.5 font-semibold text-neutral-950">{addr.recipient_name}</div>
                  <div className="text-xs text-neutral-500">{addr.phone}</div>
                  <div className="mt-1 text-xs text-neutral-600">
                    {addr.full_address}, {addr.district}, {addr.city}, {addr.province} {addr.postal_code}
                  </div>
                </div>
                <div className="flex h-fit shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEditAddress(addr)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-stone-100 hover:text-neutral-950"
                    aria-label={`Edit alamat ${addr.label}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === addr.id}
                    onClick={() => setAddressToDelete(addr)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                    aria-label={`Hapus alamat ${addr.label}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Toast
        feedback={addressFeedback}
        error={addressError}
        onCloseFeedback={() => setAddressFeedback(null)}
        onCloseError={() => setAddressError(null)}
      />

      <ConfirmModal
        open={addressToDelete !== null}
        title="Hapus alamat ini?"
        description={
          addressToDelete
            ? `Alamat "${addressToDelete.label}" (${addressToDelete.recipient_name}) akan dihapus dari buku alamat Anda. Tindakan ini tidak bisa dibatalkan.`
            : ''
        }
        confirmLabel="Ya, Hapus"
        busy={deletingId !== null}
        onConfirm={() => void confirmDeleteAddress()}
        onClose={() => setAddressToDelete(null)}
      />
    </div>
  );
}
