'use client';

import { useEffect, useState } from 'react';

interface CountdownProps {
  targetIso: string;
  serverTimeIso?: string;
  label?: string;
  onExpire?: () => void;
}

export function CountdownTimer({ targetIso, serverTimeIso, label, onExpire }: CountdownProps) {
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    const serverNow = serverTimeIso ? Date.parse(serverTimeIso) : Date.now();
    return Math.max(0, Date.parse(targetIso) - serverNow);
  });

  useEffect(() => {
    const offsetMs = serverTimeIso ? Date.parse(serverTimeIso) - Date.now() : 0;
    const targetMs = Date.parse(targetIso);

    const tick = () => {
      const syncedNow = Date.now() + offsetMs;
      const diff = Math.max(0, targetMs - syncedNow);
      setRemainingMs(diff);
      if (diff === 0 && onExpire) {
        onExpire();
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [targetIso, serverTimeIso, onExpire]);

  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {label && <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">{label}</span>}
      <div className="flex items-center gap-1 font-mono text-sm font-semibold tabular-nums text-neutral-950">
        <span className="rounded border border-neutral-200 bg-white px-2 py-1">{pad(hours)}</span>
        <span className="text-neutral-400">:</span>
        <span className="rounded border border-neutral-200 bg-white px-2 py-1">{pad(minutes)}</span>
        <span className="text-neutral-400">:</span>
        <span className="rounded border border-neutral-200 bg-white px-2 py-1">{pad(seconds)}</span>
      </div>
    </div>
  );
}
