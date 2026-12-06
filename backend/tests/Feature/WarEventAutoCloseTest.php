<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Models\AuditLog;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class WarEventAutoCloseTest extends TestCase
{
    use RefreshDatabase;

    private function makeEvent(string $slug, WarEventStatus $status, $startAt, $endAt): WarEvent
    {
        $product = Product::create(['name' => "Product {$slug}", 'slug' => "product-{$slug}", 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => strtoupper($slug).'-1', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 500, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $event = WarEvent::create([
            'title' => "Drop {$slug}", 'slug' => $slug,
            'start_at' => $startAt, 'end_at' => $endAt,
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => $status,
        ]);
        $event->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 150000, 'allocated_stock' => 5,
            'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);

        return $event;
    }

    public function test_public_list_hides_finished_events_and_shows_upcoming(): void
    {
        $this->makeEvent('finished-active', WarEventStatus::Active, now()->subHours(2), now()->subMinute());
        $this->makeEvent('live-active', WarEventStatus::Active, now()->subMinutes(5), now()->addHour());
        $this->makeEvent('upcoming-scheduled', WarEventStatus::Scheduled, now()->addDay(), now()->addDay()->addHour());
        $this->makeEvent('missed-scheduled', WarEventStatus::Scheduled, now()->subHours(3), now()->subHour());

        $response = $this->getJson('/api/v1/war-events')->assertStatus(200);

        $slugs = collect($response->json('data'))->pluck('slug')->all();
        $this->assertSame(['live-active', 'upcoming-scheduled'], $slugs);
    }

    public function test_close_finished_command_ends_overdue_events_and_is_idempotent(): void
    {
        $overdueActive = $this->makeEvent('overdue-active', WarEventStatus::Active, now()->subHours(2), now()->subMinute());
        $overdueScheduled = $this->makeEvent('overdue-scheduled', WarEventStatus::Scheduled, now()->subHours(3), now()->subHour());
        $liveActive = $this->makeEvent('still-live', WarEventStatus::Active, now()->subMinutes(5), now()->addHour());
        $draftPast = $this->makeEvent('draft-past', WarEventStatus::Draft, now()->subHours(2), now()->subMinute());

        $this->artisan('war-events:close-finished')->assertExitCode(0);

        $this->assertSame(WarEventStatus::Ended, $overdueActive->fresh()->status);
        $this->assertSame(WarEventStatus::Ended, $overdueScheduled->fresh()->status);
        $this->assertSame(WarEventStatus::Active, $liveActive->fresh()->status);
        $this->assertSame(WarEventStatus::Draft, $draftPast->fresh()->status);
        $this->assertSame(2, AuditLog::query()->where('action', 'war_event.auto_ended')->count());

        // Second run changes nothing and writes no new audit rows.
        $this->artisan('war-events:close-finished')->assertExitCode(0);
        $this->assertSame(WarEventStatus::Ended, $overdueActive->fresh()->status);
        $this->assertSame(2, AuditLog::query()->where('action', 'war_event.auto_ended')->count());
    }

    public function test_admin_can_reschedule_ended_event_and_it_reappears_publicly(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $event = $this->makeEvent('comeback-drop', WarEventStatus::Ended, now()->subDays(2), now()->subDay());

        $this->getJson('/api/v1/war-events')->assertStatus(200)->assertJsonCount(0, 'data');

        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'status' => WarEventStatus::Scheduled->value,
            'start_at' => now()->addDay()->toDateTimeString(),
            'end_at' => now()->addDay()->addHours(2)->toDateTimeString(),
        ])->assertStatus(200);

        $this->assertSame(WarEventStatus::Scheduled, $event->fresh()->status);

        Cache::flush();
        $response = $this->getJson('/api/v1/war-events')->assertStatus(200);
        $this->assertSame(['comeback-drop'], collect($response->json('data'))->pluck('slug')->all());
    }
}
