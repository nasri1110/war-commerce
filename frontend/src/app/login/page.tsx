'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { User } from '@/types/api';

export default function LoginPage() {
  const { setSession } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await setSession(res.data.token, res.data.user);

      if (res.data.user.role === 'owner') {
        router.push('/owner');
      } else if (res.data.user.role === 'admin') {
        router.push('/admin');
      } else {
        router.push('/');
      }
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'EMAIL_NOT_VERIFIED') {
        router.push(`/verify-otp?email=${encodeURIComponent(email)}`);
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Login gagal.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('Password123!');
  };

  return (
    <div className="mx-auto max-w-md space-y-6 rounded-md border border-neutral-200 bg-white p-7">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-950">Masuk ke WarDrop</h1>
        <p className="mt-1 text-sm text-neutral-500">Gunakan akun Anda untuk mengikuti rilis terbatas.</p>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-neutral-700">Email</label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@email.com"
            className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-neutral-700">Password</label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2.5 pr-11 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-neutral-500 hover:text-neutral-950"
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-xs font-medium text-neutral-600 hover:text-neutral-950 underline">
            Lupa password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded bg-neutral-950 py-3 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          {loading ? 'Memverifikasi...' : 'Masuk'}
        </button>
      </form>

      {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && (
        <div className="rounded border border-neutral-200 bg-stone-50 p-3.5 text-xs text-neutral-600 space-y-2">
          <div className="font-semibold text-neutral-800">Akses Cepat Demo (Password: Password123!)</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fillDemo('owner@wardrop.test')}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-800 hover:border-neutral-900"
            >
              Owner
            </button>
            <button
              type="button"
              onClick={() => fillDemo('admin@wardrop.test')}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-800 hover:border-neutral-900"
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => fillDemo('buyer@wardrop.test')}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-800 hover:border-neutral-900"
            >
              Buyer
            </button>
          </div>
        </div>
      )}

      <p className="text-center text-sm text-neutral-500">
        Belum memiliki akun?{' '}
        <Link href="/register" className="font-semibold text-neutral-950 underline">
          Daftar
        </Link>
      </p>
    </div>
  );
}
