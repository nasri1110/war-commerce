<?php

namespace App\Console\Commands;

use App\Enums\OrderStatus;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\WarEvent;
use Illuminate\Console\Command;

/**
 * Verifikasi oversell setelah load test war.
 *
 * Untuk tiap event loadtest: hitung qty order yang MEMEGANG stok
 * (status occupiesStock(): bukan cancelled/expired/rejected/
 * pending_approval), bandingkan dengan allocated_stock dan
 * remaining_stock. Oversell = stok terpegang melebihi alokasi.
 * Exit code FAILURE bila oversell > 0 atau remaining_stock tidak
 * konsisten (allocated - terpegang != remaining).
 */
class LoadTestVerifyCommand extends Command
{
    protected $signature = 'loadtest:verify {--mode=both : Event yang diverifikasi: direct, approval, atau both}';

    protected $description = 'Verifikasi tidak ada oversell pada event war loadtest (exit FAILURE bila oversell)';

    public function handle(): int
    {
        $mode = strtolower((string) $this->option('mode'));
        $slugs = match ($mode) {
            'direct' => ['loadtest-direct'],
            'approval' => ['loadtest-approval'],
            default => ['loadtest-direct', 'loadtest-approval'],
        };

        $failed = false;

        foreach ($slugs as $slug) {
            $event = WarEvent::query()->with('items')->where('slug', $slug)->first();
            if (! $event) {
                $this->warn("Event {$slug} tidak ditemukan — jalankan loadtest:seed dulu.");
                $failed = true;

                continue;
            }

            $this->info("Event {$slug} ({$event->checkout_mode->value})");

            $byStatus = Order::query()
                ->where('war_event_id', $event->id)
                ->selectRaw('status, COUNT(*) as total')
                ->groupBy('status')
                ->pluck('total', 'status');

            foreach ($byStatus as $status => $total) {
                $this->line("  order {$status}: {$total}");
            }
            if ($byStatus->isEmpty()) {
                $this->line('  (belum ada order)');
            }

            foreach ($event->items as $item) {
                $heldQty = (int) OrderItem::query()
                    ->where('war_event_item_id', $item->id)
                    ->whereHas('order', function ($q): void {
                        $q->whereNotIn('status', [
                            OrderStatus::Cancelled->value,
                            OrderStatus::Expired->value,
                            OrderStatus::Rejected->value,
                            OrderStatus::PendingApproval->value,
                        ]);
                    })
                    ->sum('qty');

                $queuedQty = (int) OrderItem::query()
                    ->where('war_event_item_id', $item->id)
                    ->whereHas('order', fn ($q) => $q->where('status', OrderStatus::PendingApproval->value))
                    ->sum('qty');

                $oversell = max(0, $heldQty - $item->allocated_stock);
                $expectedRemaining = $item->allocated_stock - $heldQty;
                $consistent = $expectedRemaining === $item->remaining_stock;

                $this->line(sprintf(
                    '  item #%d allocated=%d remaining=%d held=%d queued=%d oversell=%d %s',
                    $item->id,
                    $item->allocated_stock,
                    $item->remaining_stock,
                    $heldQty,
                    $queuedQty,
                    $oversell,
                    $consistent ? '(konsisten)' : "(TIDAK KONSISTEN: remaining seharusnya {$expectedRemaining})",
                ));

                if ($oversell > 0 || ! $consistent) {
                    $failed = true;
                }
            }
        }

        if ($failed) {
            $this->error('VERIFIKASI GAGAL: oversell atau stok tidak konsisten.');

            return self::FAILURE;
        }

        $this->info('VERIFIKASI LULUS: oversell = 0, stok konsisten.');

        return self::SUCCESS;
    }
}
