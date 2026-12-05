import { CheckCheck, CircleCheck, CircleX, Clock, Hourglass, Package, TimerOff, Truck, UserX, type LucideIcon } from 'lucide-react';
import type { OrderStatus } from '@/types/api';

const STATUS_STYLE: Record<OrderStatus, { label: string; className: string; dotClassName: string; Icon: LucideIcon }> = {
  pending_approval: { label: 'Menunggu Persetujuan', className: 'bg-violet-50 text-violet-800 border-violet-200', dotClassName: 'bg-violet-500', Icon: Hourglass },
  pending_payment: { label: 'Menunggu Bayar', className: 'bg-amber-50 text-amber-800 border-amber-200', dotClassName: 'bg-amber-500', Icon: Clock },
  paid: { label: 'Lunas', className: 'bg-emerald-50 text-emerald-800 border-emerald-200', dotClassName: 'bg-emerald-500', Icon: CircleCheck },
  processing: { label: 'Diproses', className: 'bg-sky-50 text-sky-800 border-sky-200', dotClassName: 'bg-sky-500', Icon: Package },
  shipped: { label: 'Dikirim', className: 'bg-indigo-50 text-indigo-800 border-indigo-200', dotClassName: 'bg-indigo-500', Icon: Truck },
  completed: { label: 'Selesai', className: 'bg-neutral-950 text-white border-neutral-950', dotClassName: 'bg-brass-300', Icon: CheckCheck },
  cancelled: { label: 'Dibatalkan', className: 'bg-red-50 text-red-700 border-red-200', dotClassName: 'bg-red-500', Icon: CircleX },
  expired: { label: 'Kedaluwarsa', className: 'bg-neutral-100 text-neutral-500 border-neutral-200', dotClassName: 'bg-neutral-400', Icon: TimerOff },
  rejected: { label: 'Ditolak Admin', className: 'bg-red-50 text-red-700 border-red-200', dotClassName: 'bg-red-500', Icon: UserX },
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const cfg = STATUS_STYLE[status] ?? {
    label: status,
    className: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    dotClassName: 'bg-neutral-400',
    Icon: Clock,
  };
  const { Icon } = cfg;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none ${cfg.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClassName}`} aria-hidden="true" />
      <Icon className="h-3 w-3" strokeWidth={2} />
      {cfg.label}
    </span>
  );
}
