<?php

namespace App\Enums;

enum OrderStatus: string
{
    case PendingApproval = 'pending_approval';
    case PendingPayment = 'pending_payment';
    case Paid = 'paid';
    case Processing = 'processing';
    case Shipped = 'shipped';
    case Completed = 'completed';
    case Cancelled = 'cancelled';
    case Expired = 'expired';
    case Rejected = 'rejected';

    public function occupiesStock(): bool
    {
        // Order di antrean persetujuan (PendingApproval) belum memegang stok
        // war — stok baru di-reserve saat admin approve — jadi tidak ada
        // stok yang perlu dilepas untuk status ini maupun Rejected.
        return ! in_array($this, [self::Cancelled, self::Expired, self::PendingApproval, self::Rejected], true);
    }

    public function canTransitionTo(self $next): bool
    {
        $allowed = match ($this) {
            // PendingApproval -> PendingPayment/Processing hanya lewat endpoint
            // approve (yang me-reserve stok + membuat charge), bukan lewat
            // update status manual, jadi transisi itu sengaja tidak diizinkan
            // di sini agar admin tidak bisa melewati reserve stok.
            self::PendingApproval => [self::Cancelled, self::Rejected],
            self::PendingPayment => [self::Paid, self::Cancelled, self::Expired],
            self::Paid => [self::Processing, self::Cancelled],
            self::Processing => [self::Shipped, self::Cancelled],
            self::Shipped => [self::Completed],
            self::Completed, self::Cancelled, self::Expired, self::Rejected => [],
        };

        return in_array($next, $allowed, true);
    }
}
