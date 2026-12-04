<?php

namespace App\Console\Commands;

use App\Services\OrderExpirationService;
use Illuminate\Console\Command;

class ExpireOrdersCommand extends Command
{
    protected $signature = 'war:expire-orders';

    protected $description = 'Expire unpaid QRIS/VA orders past their deadline and restore stock';

    public function handle(OrderExpirationService $expirationService): int
    {
        $expiredCount = $expirationService->expireOverdueOrders();
        $this->info("Expired {$expiredCount} overdue order(s).");

        return self::SUCCESS;
    }
}
