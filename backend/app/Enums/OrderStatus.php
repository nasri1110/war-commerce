<?php

namespace App\Enums;

enum OrderStatus: string
{
    case PendingPayment = 'pending_payment';
    case Paid = 'paid';
    case Processing = 'processing';
    case Shipped = 'shipped';
    case Completed = 'completed';
    case Cancelled = 'cancelled';
    case Expired = 'expired';

    public function occupiesStock(): bool
    {
        return ! in_array($this, [self::Cancelled, self::Expired], true);
    }

    public function canTransitionTo(self $next): bool
    {
        $allowed = match ($this) {
            self::PendingPayment => [self::Paid, self::Cancelled, self::Expired],
            self::Paid => [self::Processing, self::Cancelled],
            self::Processing => [self::Shipped, self::Cancelled],
            self::Shipped => [self::Completed],
            self::Completed, self::Cancelled, self::Expired => [],
        };

        return in_array($next, $allowed, true);
    }
}
