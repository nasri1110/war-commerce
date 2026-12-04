<?php

namespace App\Jobs;

use App\Enums\OrderStatus;
use App\Services\OrderExpirationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class ExpireUnpaidOrderJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [10, 30, 60];

    public function __construct(public readonly int $orderId)
    {
        $this->onQueue('high');
    }

    public function handle(OrderExpirationService $expirationService): void
    {
        $expirationService->releaseOrder($this->orderId, OrderStatus::Expired);
    }
}
