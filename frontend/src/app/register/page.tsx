'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    password_confirmation: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      router.push(`/verify-otp?email=${encodeURIComponent(form.email)}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const firstFieldError = Object.values(err.errors)[0]?.[0];
        setError(firstFieldError || err.message);
      } else {
        setError('Registrasi gagal.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-6 rounded-md border border-neutral-200 bg-white p-7">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">Registrasi</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">Buat Akun Baru</h1>
        <p className="mt-1 text-sm text-neutral-500">Verifikasi email via OTP diperlukan sebelum transaksi.</p>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <input
          required
          placeholder="Nama Lengkap" aria-label="Nama lengkap"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
        />
        <input
          type="email"
          required
          placeholder="Email Aktif" aria-label="Email aktif"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
        />
        <input
          required
          placeholder="No. WhatsApp / HP (misal 081234567890)" aria-label="Nomor WhatsApp atau HP"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
        />
        <input
          type="password"
          required
          placeholder="Password (min. 8 karakter, huruf besar, kecil & angka)" aria-label="Password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
        />
        <input
          type="password"
          required
          placeholder="Konfirmasi Password" aria-label="Konfirmasi password"
          value={form.password_confirmation}
          onChange={(e) => setForm({ ...form, password_confirmation: e.target.value })}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded bg-neutral-950 py-3 text-xs font-semibold uppercase tracking-wider text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          {loading ? 'Mendaftarkan...' : 'Daftar & Kirim OTP'}
        </button>
      </form>

      <p className="text-center text-sm text-neutral-500">
        Sudah punya akun?{' '}
        <Link href="/login" className="font-semibold text-neutral-950 underline">
          Masuk
        </Link>
      </p>
    </div>
  );
}
