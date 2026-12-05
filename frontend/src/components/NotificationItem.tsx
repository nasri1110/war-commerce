'use client';

import { Bell } from 'lucide-react';
import { cn, formatRelativeTimeID } from '@/lib/format';
import {
  getNotificationMessage,
  getNotificationTitle,
  isUnread,
} from '@/lib/notifications';
import type { NotificationItem as NotificationItemType } from '@/types/api';

interface NotificationItemProps {
  notification: NotificationItemType;
  onSelect: (notification: NotificationItemType) => void;
  /** `compact` untuk dropdown lonceng, `full` untuk halaman /notifications. */
  variant?: 'compact' | 'full';
}

/**
 * Satu baris notifikasi. Status belum dibaca ditandai titik brass dan
 * judul tebal; yang sudah dibaca tampil lebih redup agar mudah dipindai.
 */
export function NotificationItem({ notification, onSelect, variant = 'full' }: NotificationItemProps) {
  const unread = isUnread(notification);
  const title = getNotificationTitle(notification);
  const message = getNotificationMessage(notification);
  const relativeTime = formatRelativeTimeID(notification.created_at);
  const orderNumber =
    typeof notification.data?.order_number === 'string' ? notification.data.order_number : null;

  return (
    <button
      type="button"
      onClick={() => onSelect(notification)}
      aria-label={`${title}${message ? `. ${message}` : ''}. ${relativeTime}${unread ? '. Belum dibaca' : ''}`}
      className={cn(
        'flex w-full items-start gap-3 text-left transition-colors hover:bg-stone-50 focus:outline-none focus-visible:bg-stone-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-950/20',
        variant === 'compact' ? 'px-4 py-3' : 'px-5 py-4 sm:px-6',
        unread && 'bg-brass-50/60',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex shrink-0 items-center justify-center rounded-full ring-1',
          variant === 'compact' ? 'h-8 w-8' : 'h-10 w-10',
          unread
            ? 'bg-white text-brass-700 ring-brass-200'
            : 'bg-stone-100 text-neutral-400 ring-neutral-200',
        )}
        aria-hidden="true"
      >
        <Bell className={variant === 'compact' ? 'h-4 w-4' : 'h-5 w-5'} strokeWidth={1.75} />
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span
            className={cn(
              'truncate text-sm leading-snug',
              unread ? 'font-semibold text-neutral-950' : 'font-medium text-neutral-700',
            )}
          >
            {title}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">{relativeTime}</span>
        </span>
        {message && (
          <span className="mt-0.5 line-clamp-2 block text-sm leading-snug text-neutral-500">
            {message}
          </span>
        )}
        {orderNumber && (
          <span className="mt-1 block font-mono text-[11px] text-neutral-400">{orderNumber}</span>
        )}
      </span>

      {unread && (
        <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brass-500" aria-hidden="true" />
      )}
    </button>
  );
}
