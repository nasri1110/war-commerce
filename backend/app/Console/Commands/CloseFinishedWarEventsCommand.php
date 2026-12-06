<?php

namespace App\Console\Commands;

use App\Enums\WarEventStatus;
use App\Models\WarEvent;
use App\Services\AuditLogService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;

class CloseFinishedWarEventsCommand extends Command
{
    protected $signature = 'war-events:close-finished';

    protected $description = 'Mark war events whose end_at has passed as ended';

    public function handle(AuditLogService $audit): int
    {
        // Only Active/Scheduled events past their end_at are touched, so
        // re-running is a no-op (idempotent) and Draft/Ended events are
        // never rewritten. Activation stays a manual admin decision:
        // this command only closes, it never starts an event.
        $finished = WarEvent::query()
            ->whereIn('status', [WarEventStatus::Active->value, WarEventStatus::Scheduled->value])
            ->where('end_at', '<=', now())
            ->get();

        foreach ($finished as $event) {
            $oldValues = $event->toArray();
            $event->update(['status' => WarEventStatus::Ended]);
            $audit->record(null, 'war_event.auto_ended', WarEvent::class, $event->id, $oldValues, $event->fresh()->toArray());
        }

        if ($finished->isNotEmpty()) {
            // Landing list is cached for 10s; drop it so closed events
            // disappear immediately instead of lingering in the cache.
            Cache::forget('catalog:war-events');
        }

        $this->info("Closed {$finished->count()} finished war event(s).");

        return self::SUCCESS;
    }
}
