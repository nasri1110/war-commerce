<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\OrderStatusHistory;
use App\Models\Product;
use App\Models\User;
use App\Services\OrderExpirationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class OrderTimelineTest extends TestCase
{
    use RefreshDatabase;

    public function test_checkout_to_shipped_transitions_are_recorded_in_order(): void
    {
        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value);

        $orderId = (int) $checkoutRes->json('data.id');
        $orderNumber = (string) $checkoutRes->json('data.order_number');

        // Pelunasan via simulasi sandbox (PaymentService::markAsPaid).
        // Panggilan kedua adalah replay: tidak boleh mencatat entri paid ganda.
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);

        // Admin memproses lalu mengirim pesanan.
        $this->actingAs($admin)->patchJson("/api/v1/admin/orders/{$orderId}/status", [
            'status' => OrderStatus::Processing->value,
        ])->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Processing->value);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/ship", [
            'tracking_number' => 'JNE1234567890',
            'courier_code' => 'jne',
        ])->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Shipped->value);

        $statuses = OrderStatusHistory::query()
            ->where('order_id', $orderId)
            ->orderBy('created_at')
            ->orderBy('id')
            ->pluck('status')
            ->map(fn ($status) => $status instanceof OrderStatus ? $status->value : (string) $status)
            ->all();

        $this->assertSame([
            OrderStatus::PendingPayment->value,
            OrderStatus::Paid->value,
            OrderStatus::Processing->value,
            OrderStatus::Shipped->value,
        ], $statuses);
    }

    public function test_buyer_order_detail_includes_timeline_and_tracking(): void
    {
        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201);

        $orderId = (int) $checkoutRes->json('data.id');
        $orderNumber = (string) $checkoutRes->json('data.order_number');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/ship", [
            'tracking_number' => 'JNE9876543210',
            'courier_code' => 'jne',
        ])->assertStatus(200);

        $res = $this->actingAs($buyer)->getJson("/api/v1/orders/{$orderNumber}");
        $res->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Shipped->value)
            ->assertJsonPath('data.tracking_number', 'JNE9876543210')
            ->assertJsonPath('data.courier_code', 'jne')
            ->assertJsonPath('data.courier_service', 'REG')
            ->assertJsonStructure([
                'data' => [
                    'timeline' => [
                        ['status', 'at'],
                    ],
                ],
            ]);

        $timeline = $res->json('data.timeline');
        $this->assertSame([
            OrderStatus::PendingPayment->value,
            OrderStatus::Paid->value,
            OrderStatus::Shipped->value,
        ], array_column($timeline, 'status'));

        foreach ($timeline as $entry) {
            $this->assertNotEmpty($entry['at']);
        }
        // Timeline terurut kronologis.
        $times = array_column($timeline, 'at');
        $sorted = $times;
        sort($sorted);
        $this->assertSame($sorted, $times);

        // IDOR: pembeli lain tidak bisa melihat detail/timeline order ini.
        $stranger = User::factory()->create();
        $this->actingAs($stranger)->getJson("/api/v1/orders/{$orderNumber}")
            ->assertStatus(404);
    }

    public function test_cancelled_order_has_no_shipped_timeline_entry(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201);

        $orderId = (int) $checkoutRes->json('data.id');
        $orderNumber = (string) $checkoutRes->json('data.order_number');

        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Cancelled);

        $this->assertSame(OrderStatus::Cancelled, Order::query()->findOrFail($orderId)->status);
        $this->assertDatabaseMissing('order_status_histories', [
            'order_id' => $orderId,
            'status' => OrderStatus::Shipped->value,
        ]);

        $res = $this->actingAs($buyer)->getJson("/api/v1/orders/{$orderNumber}");
        $res->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Cancelled->value);

        $this->assertSame([
            OrderStatus::PendingPayment->value,
            OrderStatus::Cancelled->value,
        ], array_column($res->json('data.timeline'), 'status'));
    }

    public function test_update_without_status_change_records_no_history(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::Processing->value);

        $order = Order::query()->findOrFail((int) $checkoutRes->json('data.id'));
        $this->assertSame(1, $order->statusHistories()->count());

        // Update yang tidak mengubah status tidak menambah entri timeline.
        $order->update(['notes' => 'Titip di satpam.']);
        $this->assertSame(1, $order->statusHistories()->count());
    }

    public function test_backfill_builds_history_for_legacy_orders(): void
    {
        $buyer = User::factory()->create();

        // Order "lama" disisipkan langsung lewat query builder sehingga
        // tidak ada event Eloquent dan tidak ada baris riwayat.
        $legacyId = DB::table('orders')->insertGetId([
            'order_number' => 'WD-LEGACY-1',
            'user_id' => $buyer->id,
            'war_event_id' => null,
            'shipping_address_snapshot' => json_encode(['recipient_name' => $buyer->name]),
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'shipping_cost' => 10000,
            'subtotal' => 200000,
            'service_fee' => 0,
            'total_amount' => 210000,
            'payment_method' => 'qris',
            'status' => OrderStatus::Shipped->value,
            'tracking_number' => 'JNE000111222',
            'expires_at' => null,
            'paid_at' => '2026-12-01 10:05:00',
            'shipped_at' => '2026-12-02 09:00:00',
            'completed_at' => null,
            'cancelled_at' => null,
            'created_at' => '2026-12-01 10:00:00',
            'updated_at' => '2026-12-02 09:00:00',
        ]);

        $this->assertSame(0, OrderStatusHistory::query()->where('order_id', $legacyId)->count());

        $migration = require database_path('migrations/2026_12_05_000010_create_order_status_histories_table.php');
        $migration->backfill();

        $entries = OrderStatusHistory::query()
            ->where('order_id', $legacyId)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->map(fn (OrderStatusHistory $h): array => [
                'status' => $h->status->value,
                'at' => $h->created_at->format('Y-m-d H:i:s'),
            ])
            ->all();

        $this->assertSame([
            ['status' => OrderStatus::PendingPayment->value, 'at' => '2026-12-01 10:00:00'],
            ['status' => OrderStatus::Paid->value, 'at' => '2026-12-01 10:05:00'],
            ['status' => OrderStatus::Shipped->value, 'at' => '2026-12-02 09:00:00'],
        ], $entries);

        // Backfill kedua tidak menggandakan entri.
        $migration->backfill();
        $this->assertSame(3, OrderStatusHistory::query()->where('order_id', $legacyId)->count());
    }

    private function createVariant()
    {
        $product = Product::create([
            'name' => 'Timeline Hoodie',
            'slug' => 'timeline-hoodie-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'TL-'.uniqid(),
            'name' => 'Size L',
            'price' => 200000,
            'weight_gram' => 600,
            'stock_regular' => 10,
            'is_active' => true,
        ]);
    }

    private function createAddress(User $user)
    {
        return $user->addresses()->create([
            'label' => 'Rumah',
            'recipient_name' => $user->name,
            'phone' => $user->phone,
            'province' => 'DKI Jakarta',
            'city' => 'Jakarta Selatan',
            'district' => 'Setiabudi',
            'postal_code' => '12910',
            'full_address' => 'Jl. Sudirman No. 1',
            'is_default' => true,
        ]);
    }
}
