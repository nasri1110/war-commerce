'use client';

import { useEffect, useRef, useState } from 'react';

interface CountdownProps {
  targetIso: string;
  serverTimeIso?: string;
  label?: string;
  onExpire?: () => void;
  size?: 'sm' | 'lg';
}

function computeRemainingMs(targetIso: string, serverTimeIso?: string): number {
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return 0;
  const serverNow = serverTimeIso ? Date.parse(serverTimeIso) : Date.now();
  const now = Number.isNaN(serverNow) ? Date.now() : serverNow;
  return Math.max(0, targetMs - now);
}

export function CountdownTimer({ targetIso, serverTimeIso, label, onExpire, size = 'sm' }: CountdownProps) {
  const [remainingMs, setRemainingMs] = useState<number>(() => computeRemainingMs(targetIso, serverTimeIso));
  // onExpire hanya boleh dipanggil sekali per target; tanpa penjaga ini callback
  // (mis. refetch stok) terpanggil setiap detik selamanya setelah waktu habis.
  const expiredForRef = useRef<string | null>(null);

  useEffect(() => {
    const targetMs = Date.parse(targetIso);
    const parsedServer = serverTimeIso ? Date.parse(serverTimeIso) : NaN;
    const offsetMs = Number.isNaN(parsedServer) ? 0 : parsedServer - Date.now();

    const tick = () => {
      if (Number.isNaN(targetMs)) {
        setRemainingMs(0);
        return true;
      }
      const syncedNow = Date.now() + offsetMs;
      const diff = Math.max(0, targetMs - syncedNow);
      setRemainingMs(diff);
      if (diff === 0) {
        if (onExpire && expiredForRef.current !== targetIso) {
          expiredForRef.current = targetIso;
          onExpire();
        }
        return true;
      }
      return false;
    };

    if (tick()) return undefined;
    const timer = setInterval(() => {
      if (tick()) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [targetIso, serverTimeIso, onExpire]);

  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  const digitClass =
    size === 'lg'
      ? 'rounded-md border border-neutral-200 bg-white px-3 py-2 text-2xl'
      : 'rounded border border-neutral-200 bg-white px-2 py-1';

  return (
    <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {label && <span className="text-xs font-medium text-neutral-500">{label}</span>}
      <div className={`flex items-center gap-1 font-display font-semibold tabular-nums text-neutral-950 ${size === 'lg' ? '' : 'text-sm'}`}>
        <span className={digitClass}>{pad(hours)}</span>
        <span className="text-neutral-400">:</span>
        <span className={digitClass}>{pad(minutes)}</span>
        <span className="text-neutral-400">:</span>
        <span className={digitClass}>{pad(seconds)}</span>
      </div>
    </div>
  );
}
