import { CircleCheck, CircleX, Hourglass, LoaderCircle, type LucideIcon } from 'lucide-react';
import { getRefundStatusMeta } from '@/lib/refund';
import { cn } from '@/lib/format';
import type { RefundStatus } from '@/types/api';

const REFUND_STYLE: Record<
  Exclude<RefundStatus, 'none'>,
  { className: string; dotClassName: string; Icon: LucideIcon }
> = {
  pending: {
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClassName: 'bg-amber-500',
    Icon: Hourglass,
  },
  processing: {
    className: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClassName: 'bg-sky-500',
    Icon: LoaderCircle,
  },
  completed: {
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClassName: 'bg-emerald-500',
    Icon: CircleCheck,
  },
  failed: {
    className: 'bg-red-50 text-red-700 border-red-200',
    dotClassName: 'bg-red-500',
    Icon: CircleX,
  },
};

/**
 * Badge status refund di samping StatusBadge pesanan.
 * Tidak tampil untuk pesanan tanpa refund (status none/kosong).
 */
export function RefundBadge({ status }: { status?: RefundStatus | string | null }) {
  if (!status || status === 'none') return null;

  const cfg = REFUND_STYLE[status as Exclude<RefundStatus, 'none'>] ?? {
    className: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    dotClassName: 'bg-neutral-400',
    Icon: Hourglass,
  };
  const { Icon } = cfg;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
        cfg.className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', cfg.dotClassName)} aria-hidden="true" />
      <Icon className="h-3 w-3" strokeWidth={2} />
      {getRefundStatusMeta(status).label}
    </span>
  );
}
