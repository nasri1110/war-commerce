'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';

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
    <div className="mx-auto max-w-md space-y-5 rounded-md border border-neutral-200 bg-white p-7">
      <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Reset Password</h1>
      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {message && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

      {step === 'request' ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <input
            type="email"
            required
            placeholder="Masukkan Email Akun" aria-label="Email akun"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded bg-neutral-950 py-3 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
          >
            {loading ? 'Mengirim...' : 'Kirim Kode OTP Reset'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleReset} className="space-y-4">
          <input
            required
            maxLength={6}
            placeholder="6 Digit Kode OTP" aria-label="Kode OTP 6 digit"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950"
          />
          <input
            type="password"
            required
            placeholder="Password Baru" aria-label="Password baru"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950"
          />
          <input
            type="password"
            required
            placeholder="Konfirmasi Password Baru" aria-label="Konfirmasi password baru"
            value={passwordConfirmation}
            onChange={(e) => setPasswordConfirmation(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded bg-neutral-950 py-3 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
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
