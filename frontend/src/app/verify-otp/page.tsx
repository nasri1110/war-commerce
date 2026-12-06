'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { User } from '@/types/api';

function VerifyOtpInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { setSession } = useAuth();

  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; refresh_token: string; expires_in: number; user: User }>('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      });
      await setSession(
        { token: res.data.token, refresh_token: res.data.refresh_token, expires_in: res.data.expires_in },
        res.data.user,
      );
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verifikasi gagal.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resending) return;
    setResending(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch('/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email, type: 'register' }),
      });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim ulang OTP.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-5 rounded-md border border-neutral-200 bg-white p-7">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-950">Konfirmasi Kode OTP</h1>
        <p className="mt-1 text-sm text-neutral-500">Masukkan 6 digit kode yang dikirim ke email Anda.</p>
      </div>

      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {message && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

      <form onSubmit={handleVerify} className="space-y-4">
        <input
          type="email"
          required
          placeholder="Email" aria-label="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950"
        />
        <input
          required
          maxLength={6}
          placeholder="6 Digit Kode OTP" aria-label="Kode OTP 6 digit"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          className="w-full rounded border border-neutral-300 bg-white px-3 py-3 text-center font-mono text-xl sm:text-2xl tracking-[0.35em] sm:tracking-[0.5em] text-neutral-950"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded bg-neutral-950 py-3 text-sm font-semibold text-white hover:bg-neutral-800"
        >
          {loading ? 'Memeriksa...' : 'Verifikasi & Masuk'}
        </button>
      </form>

      <button
        type="button"
        disabled={resending}
        onClick={handleResend}
        className="w-full text-center text-xs font-medium text-neutral-700 underline disabled:opacity-50"
      >
        {resending ? 'Mengirim...' : 'Kirim Ulang Kode OTP'}
      </button>
    </div>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-neutral-200/70" />}>
      <VerifyOtpInner />
    </Suspense>
  );
}
