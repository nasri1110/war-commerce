import { CheckCheck, CircleCheck, CircleX, Clock, Package, TimerOff, Truck, type LucideIcon } from 'lucide-react';
import type { OrderStatus } from '@/types/api';

const STATUS_STYLE: Record<OrderStatus, { label: string; className: string; Icon: LucideIcon }> = {
  pending_payment: { label: 'Menunggu Bayar', className: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Clock },
  paid: { label: 'Lunas', className: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: CircleCheck },
  processing: { label: 'Diproses', className: 'bg-sky-50 text-sky-800 border-sky-200', Icon: Package },
  shipped: { label: 'Dikirim', className: 'bg-indigo-50 text-indigo-800 border-indigo-200', Icon: Truck },
  completed: { label: 'Selesai', className: 'bg-neutral-900 text-white border-neutral-900', Icon: CheckCheck },
  cancelled: { label: 'Dibatalkan', className: 'bg-red-50 text-red-700 border-red-200', Icon: CircleX },
  expired: { label: 'Kedaluwarsa', className: 'bg-neutral-100 text-neutral-500 border-neutral-200', Icon: TimerOff },
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const cfg = STATUS_STYLE[status] ?? {
    label: status,
    className: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    Icon: Clock,
  };
  const { Icon } = cfg;

  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${cfg.className}`}>
      <Icon className="h-3 w-3" />
      {cfg.label}
    </span>
  );
}
