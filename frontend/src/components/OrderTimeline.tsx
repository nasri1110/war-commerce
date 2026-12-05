'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  CircleCheck,
  CircleX,
  Clock,
  Copy,
  Hourglass,
  Package,
  ReceiptText,
  TimerOff,
  Truck,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import { formatDateTimeID } from '@/lib/format';
import type { Order, OrderStatus } from '@/types/api';

type StageKey =
  | 'created'
  | 'pending_approval'
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'completed';

type StageState = 'done' | 'current' | 'upcoming';

interface Stage {
  key: StageKey;
  label: string;
  description: string;
  Icon: LucideIcon;
  at: string | null;
  state: StageState;
}

const STAGE_ORDER: StageKey[] = [
  'created',
  'pending_approval',
  'pending_payment',
  'paid',
  'processing',
  'shipped',
  'completed',
];

const STAGE_META: Record<StageKey, { label: string; description: string; Icon: LucideIcon }> = {
  created: {
    label: 'Pesanan Dibuat',
    description: 'Pesanan Anda berhasil dibuat dan tercatat di WarDrop.',
    Icon: ReceiptText,
  },
  pending_approval: {
    label: 'Menunggu Persetujuan Admin',
    description: 'Admin sedang meninjau antrean rilis ini. Anda belum perlu membayar.',
    Icon: Hourglass,
  },
  pending_payment: {
    label: 'Menunggu Pembayaran',
    description: 'Selesaikan pembayaran sebelum batas waktu berakhir.',
    Icon: Clock,
  },
  paid: {
    label: 'Pembayaran Lunas',
    description: 'Pembayaran diterima dan pesanan Anda terkonfirmasi.',
    Icon: CircleCheck,
  },
  processing: {
    label: 'Diproses Penjual',
    description: 'Penjual sedang menyiapkan dan mengemas pesanan Anda.',
    Icon: Package,
  },
  shipped: {
    label: 'Dikirim',
    description: 'Paket sudah diserahkan ke kurir dan dalam perjalanan.',
    Icon: Truck,
  },
  completed: {
    label: 'Selesai',
    description: 'Pesanan selesai. Terima kasih sudah berbelanja di WarDrop.',
    Icon: CheckCheck,
  },
};

const TERMINAL_META: Partial<
  Record<OrderStatus, { label: string; description: string; Icon: LucideIcon; className: string; iconClassName: string }>
> = {
  cancelled: {
    label: 'Pesanan Dibatalkan',
    description: 'Pesanan ini telah dibatalkan dan tidak dilanjutkan ke pengiriman.',
    Icon: CircleX,
    className: 'border-red-200 bg-red-50 text-red-800',
    iconClassName: 'text-red-600',
  },
  expired: {
    label: 'Pesanan Kedaluwarsa',
    description: 'Batas waktu pembayaran terlewati sehingga pesanan ini kedaluwarsa.',
    Icon: TimerOff,
    className: 'border-neutral-200 bg-neutral-50 text-neutral-700',
    iconClassName: 'text-neutral-500',
  },
  rejected: {
    label: 'Pesanan Ditolak Admin',
    description: 'Maaf, pesanan Anda tidak disetujui untuk rilis ini.',
    Icon: UserX,
    className: 'border-red-200 bg-red-50 text-red-800',
    iconClassName: 'text-red-600',
  },
};

const COURIER_NAMES: Record<string, string> = {
  jne: 'JNE',
  jnt: 'J&T Express',
  'j&t': 'J&T Express',
  sicepat: 'SiCepat',
  anteraja: 'AnterAja',
  pos: 'POS Indonesia',
  tiki: 'TIKI',
  wahana: 'Wahana',
  lion: 'Lion Parcel',
  gosend: 'GoSend',
  grabexpress: 'GrabExpress',
  paxel: 'Paxel',
};

export function courierDisplayName(code: string | null | undefined): string {
  if (!code) return '-';
  return COURIER_NAMES[code.toLowerCase()] ?? code.toUpperCase();
}

function buildStages(order: Order): Stage[] {
  const timeline = order.timeline ?? [];
  const atByStatus = new Map<OrderStatus, string | null>();
  for (const entry of timeline) {
    if (!atByStatus.has(entry.status)) {
      atByStatus.set(entry.status, entry.at);
    }
  }

  const atFor = (key: StageKey): string | null => {
    if (key === 'created') {
      return order.created_at ?? null;
    }
    const fromTimeline = atByStatus.get(key);
    if (fromTimeline) return fromTimeline;
    if (key === 'paid') return order.paid_at;
    if (key === 'shipped') return order.shipped_at;
    if (key === 'completed') return order.completed_at;
    return null;
  };

  const isCod = order.payment_method === 'cod';
  const hasApprovalStage =
    atByStatus.has('pending_approval') ||
    order.status === 'pending_approval' ||
    order.status === 'rejected';

  const included = STAGE_ORDER.filter((key) => {
    if (key === 'pending_approval') return hasApprovalStage;
    if (key === 'pending_payment') {
      return !isCod && (atByStatus.has('pending_payment') || order.status === 'pending_payment' || hasApprovalStage);
    }
    if (key === 'paid') return !isCod;
    return true;
  });

  const terminal = TERMINAL_META[order.status];

  // Tahap yang dianggap "berjalan": status saat ini, kecuali paid yang
  // berarti pembayaran selesai dan pesanan menunggu diproses penjual.
  const currentKey: StageKey | null = terminal
    ? null
    : order.status === 'paid'
      ? 'processing'
      : (order.status as StageKey);
  const currentIndex = currentKey ? STAGE_ORDER.indexOf(currentKey) : -1;

  // Untuk status akhir (dibatalkan/kedaluwarsa/ditolak) timeline berhenti
  // di tahap terakhir yang benar-benar tercapai; tahap sesudahnya tidak
  // ditampilkan agar tidak terbaca seolah-olah sudah terjadi.
  let reachedIndex = -1;
  if (terminal) {
    for (const key of included) {
      if (atFor(key)) {
        reachedIndex = Math.max(reachedIndex, STAGE_ORDER.indexOf(key));
      }
    }
    if (reachedIndex < 0) reachedIndex = 0;
  }

  const stages: Stage[] = [];
  for (const key of included) {
    const index = STAGE_ORDER.indexOf(key);
    if (terminal && index > reachedIndex) continue;

    const at = atFor(key);
    let state: StageState;
    if (terminal) {
      state = 'done';
    } else if (key === currentKey && order.status !== 'completed') {
      state = 'current';
    } else if (at || index < currentIndex || order.status === 'completed') {
      state = 'done';
    } else {
      state = 'upcoming';
    }

    const meta = STAGE_META[key];
    stages.push({
      key,
      label: meta.label,
      description:
        key === 'processing' && order.status === 'paid'
          ? 'Pembayaran diterima — penjual akan segera menyiapkan pesanan Anda.'
          : meta.description,
      Icon: meta.Icon,
      at,
      state,
    });
  }

  return stages;
}

export function OrderTimeline({ order }: { order: Order }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const stages = buildStages(order);
  const terminal = TERMINAL_META[order.status];
  const terminalAt = order.timeline?.find((entry) => entry.status === order.status)?.at ?? null;
  const TerminalIcon = terminal?.Icon;

  const handleCopyTracking = async () => {
    if (!order.tracking_number) return;
    try {
      await navigator.clipboard.writeText(order.tracking_number);
      setCopied(true);
      setCopyFailed(false);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard bisa ditolak browser (izin/konteks tidak aman): beri tahu pengguna.
      setCopyFailed(true);
    }
  };

  return (
    <section
      aria-label="Pelacakan pesanan"
      className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-premium sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass-600">Pelacakan Pesanan</p>
          <h2 className="mt-1 font-display text-base font-semibold tracking-tight text-neutral-950">
            Perjalanan Pesanan Anda
          </h2>
        </div>
        {order.tracking_number && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800">
            <Truck className="h-3 w-3" strokeWidth={2} />
            {courierDisplayName(order.courier_code)}
            {order.courier_service ? ` ${order.courier_service}` : ''}
          </span>
        )}
      </div>

      {terminal && TerminalIcon && (
        <div className={`mt-4 flex items-start gap-3 rounded-xl border px-4 py-3 ${terminal.className}`} role="status">
          <TerminalIcon className={`mt-0.5 h-5 w-5 shrink-0 ${terminal.iconClassName}`} strokeWidth={2} />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{terminal.label}</p>
            <p className="mt-0.5 text-sm opacity-90">
              {terminal.description}
              {order.status === 'rejected' && order.rejection_reason ? (
                <>
                  {' '}Alasan: <strong>{order.rejection_reason}</strong>
                </>
              ) : null}
            </p>
          </div>
        </div>
      )}

      <ol className="mt-5">
        {stages.map((stage, i) => {
          const { Icon } = stage;
          const isLast = i === stages.length - 1 && !terminal;
          return (
            <li
              key={stage.key}
              aria-current={stage.state === 'current' ? 'step' : undefined}
              className="relative flex gap-4 pb-6 last:pb-0"
            >
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 left-[19px] top-11 w-px ${
                    stage.state === 'done' ? 'bg-neutral-950/70' : 'bg-neutral-200'
                  }`}
                />
              )}
              <span
                aria-hidden="true"
                className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
                  stage.state === 'done'
                    ? 'border-neutral-950 bg-neutral-950 text-white'
                    : stage.state === 'current'
                      ? 'border-brass-400 bg-brass-50 text-brass-700 ring-4 ring-brass-100'
                      : 'border-neutral-200 bg-white text-neutral-400'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
              </span>
              <div className="min-w-0 pt-1.5">
                <p
                  className={`text-sm font-semibold ${
                    stage.state === 'upcoming' ? 'text-neutral-400' : 'text-neutral-950'
                  }`}
                >
                  {stage.label}
                  {stage.state === 'current' && (
                    <span className="ml-2 rounded-full bg-brass-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brass-700">
                      Berlangsung
                    </span>
                  )}
                </p>
                {stage.at && stage.state !== 'upcoming' && (
                  <p className="mt-0.5 text-xs tabular-nums text-neutral-500">{formatDateTimeID(stage.at)}</p>
                )}
                <p className={`mt-1 text-sm ${stage.state === 'upcoming' ? 'text-neutral-400' : 'text-neutral-600'}`}>
                  {stage.description}
                </p>
              </div>
            </li>
          );
        })}

        {terminal && TerminalIcon && (
          <li className="relative flex gap-4">
            <span
              aria-hidden="true"
              className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
                order.status === 'expired'
                  ? 'border-neutral-300 bg-neutral-50 text-neutral-500'
                  : 'border-red-300 bg-red-50 text-red-600'
              }`}
            >
              <TerminalIcon className="h-[18px] w-[18px]" strokeWidth={2} />
            </span>
            <div className="min-w-0 pt-1.5">
              <p className="text-sm font-semibold text-neutral-950">{terminal.label}</p>
              {terminalAt && (
                <p className="mt-0.5 text-xs tabular-nums text-neutral-500">{formatDateTimeID(terminalAt)}</p>
              )}
              <p className="mt-1 text-sm text-neutral-600">Timeline berhenti di sini.</p>
            </div>
          </li>
        )}
      </ol>

      {order.tracking_number && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-stone-50 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-neutral-500">
              Nomor Resi · {courierDisplayName(order.courier_code)}
              {order.courier_service ? ` ${order.courier_service}` : ''}
            </p>
            <p className="mt-0.5 break-all font-mono text-base font-bold tracking-wide text-neutral-950">
              {order.tracking_number}
            </p>
            {copyFailed && (
              <p className="mt-1 text-xs text-red-700">Gagal menyalin nomor resi. Salin manual nomor yang tertera.</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleCopyTracking}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-800 hover:border-neutral-900"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Tersalin' : 'Salin Resi'}
          </button>
        </div>
      )}
    </section>
  );
}
