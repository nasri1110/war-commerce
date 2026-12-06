'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';
import { Field, Input, PasswordInput } from '@/components/ui/Field';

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
    <div className="mx-auto max-w-md space-y-6 rounded-2xl border border-neutral-200/90 bg-white p-7 shadow-premium">
      <div>
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-600">
          <span className="h-px w-6 bg-brass-400" aria-hidden="true" />
          Akun WarDrop
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-neutral-950">Buat Akun Baru</h1>
        <p className="mt-1 text-sm text-neutral-500">Verifikasi email via OTP diperlukan sebelum transaksi.</p>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Nama Lengkap" htmlFor="register-name">
          <Input
            id="register-name"
            required
            autoComplete="name"
            placeholder="Nama lengkap"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Email Aktif" htmlFor="register-email">
          <Input
            id="register-email"
            type="email"
            required
            autoComplete="email"
            placeholder="nama@email.com"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        <Field label="No. WhatsApp / HP" htmlFor="register-phone">
          <Input
            id="register-phone"
            required
            autoComplete="tel"
            inputMode="tel"
            placeholder="Mis. 081234567890"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </Field>
        <Field label="Password" htmlFor="register-password" hint="Min. 8 karakter, kombinasi huruf besar, kecil, dan angka.">
          <PasswordInput
            id="register-password"
            required
            autoComplete="new-password"
            placeholder="••••••••"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <Field label="Konfirmasi Password" htmlFor="register-password-confirmation">
          <PasswordInput
            id="register-password-confirmation"
            required
            autoComplete="new-password"
            placeholder="Ulangi password"
            value={form.password_confirmation}
            onChange={(e) => setForm({ ...form, password_confirmation: e.target.value })}
          />
        </Field>
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-neutral-950 py-3 text-sm font-semibold text-white shadow-soft transition-colors hover:bg-neutral-800 disabled:opacity-50"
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
