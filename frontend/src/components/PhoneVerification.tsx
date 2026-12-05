'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ShieldCheck, Smartphone } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface PhoneVerificationProps {
  /** Nomor HP terdaftar (tersimpan di profil) yang akan menerima kode OTP. */
  phone: string | null;
  /** Dipanggil setelah verifikasi berhasil dan data user dimuat ulang. */
  onVerified?: () => void;
}

const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Langkah verifikasi nomor HP via OTP: minta kode ke nomor terdaftar,
 * lalu masukkan 6 digit kode. Dipakai di halaman profil dan sebagai
 * langkah inline di checkout war saat backend menolak PHONE_NOT_VERIFIED.
 */
export function PhoneVerification({ phone, onVerified }: PhoneVerificationProps) {
  const { refreshMe } = useAuth();

  const [step, setStep] = useState<'idle' | 'sent' | 'done'>('idle');
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, []);

  const startCooldown = () => {
    setCooldown(RESEND_COOLDOWN_SECONDS);
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    cooldownRef.current = setInterval(() => {
      setCooldown((s) => {
        if (s <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  const handleSend = async () => {
    if (sending || cooldown > 0) return;
    setSending(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ phone: string; expires_minutes: number }>('/phone/send-otp', {
        method: 'POST',
      });
      setStep('sent');
      setInfo(`Kode OTP dikirim ke ${res.data.phone}. Berlaku ${res.data.expires_minutes} menit.`);
      startCooldown();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim kode OTP.');
    } finally {
      setSending(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    setVerifying(true);
    setError(null);
    setInfo(null);
    try {
      await apiFetch('/phone/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setStep('done');
      await refreshMe();
      onVerified?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verifikasi gagal. Periksa kode Anda.');
    } finally {
      setVerifying(false);
    }
  };

  if (!phone) {
    return (
      <p className="text-sm text-neutral-500">
        Akun Anda belum memiliki nomor HP. Isi dan simpan nomor HP di profil terlebih dahulu, lalu verifikasi di sini.
      </p>
    );
  }

  if (step === 'done') {
    return (
      <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        Nomor HP {phone} berhasil diverifikasi.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 text-sm text-neutral-600">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500" />
        <span>
          Kode OTP 6 digit akan dikirim ke nomor terdaftar <strong className="text-neutral-900">{phone}</strong>.
          Pastikan nomor ini aktif menerima SMS/WhatsApp.
        </span>
      </p>

      {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
      {info && <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{info}</div>}

      {step === 'idle' && (
        <button
          type="button"
          disabled={sending}
          onClick={handleSend}
          className="inline-flex items-center gap-2 rounded bg-neutral-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4" />
          {sending ? 'Mengirim Kode...' : 'Kirim Kode OTP'}
        </button>
      )}

      {step === 'sent' && (
        <form onSubmit={handleVerify} className="space-y-3">
          <input
            required
            maxLength={6}
            inputMode="numeric"
            placeholder="6 Digit Kode OTP"
            aria-label="Kode OTP 6 digit"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="w-full rounded border border-neutral-300 bg-white px-3 py-3 text-center font-mono text-xl tracking-[0.35em] text-neutral-950"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={verifying || code.length !== 6}
              className="inline-flex items-center gap-2 rounded bg-neutral-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifying ? 'Memeriksa...' : 'Verifikasi Nomor HP'}
            </button>
            <button
              type="button"
              disabled={sending || cooldown > 0}
              onClick={handleSend}
              className="text-xs font-medium text-neutral-700 underline disabled:opacity-50"
            >
              {cooldown > 0 ? `Kirim ulang dalam ${cooldown} detik` : sending ? 'Mengirim...' : 'Kirim Ulang Kode'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
