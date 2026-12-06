'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';
import { Field, Input, PasswordInput } from '@/components/ui/Field';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
      setStep('reset');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          code,
          password,
          password_confirmation: passwordConfirmation,
        }),
      });
      router.push('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset password gagal.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-2xl border border-neutral-200/90 bg-white p-7 shadow-premium">
      <div>
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-brass-600">
          <span className="h-px w-6 bg-brass-400" aria-hidden="true" />
          Akun WarDrop
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-neutral-950">Reset Password</h1>
      </div>
      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {message && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

      {step === 'request' ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <Field label="Email Akun" htmlFor="forgot-email">
            <Input
              id="forgot-email"
              type="email"
              required
              autoComplete="email"
              placeholder="nama@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-neutral-950 py-3 text-sm font-semibold text-white shadow-soft transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            {loading ? 'Mengirim...' : 'Kirim Kode OTP Reset'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleReset} className="space-y-4">
          <Field label="Kode OTP" htmlFor="forgot-code">
            <Input
              id="forgot-code"
              required
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6 digit kode OTP"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label="Password Baru" htmlFor="forgot-password">
            <PasswordInput
              id="forgot-password"
              required
              autoComplete="new-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Konfirmasi Password Baru" htmlFor="forgot-password-confirmation">
            <PasswordInput
              id="forgot-password-confirmation"
              required
              autoComplete="new-password"
              placeholder="Ulangi password baru"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
            />
          </Field>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-neutral-950 py-3 text-sm font-semibold text-white shadow-soft transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            {loading ? 'Menyimpan...' : 'Simpan Password Baru'}
          </button>
        </form>
      )}

      <p className="text-center text-xs text-neutral-500">
        <Link href="/login" className="font-medium text-neutral-900 underline">
          Kembali ke halaman Login
        </Link>
      </p>
    </div>
  );
}
