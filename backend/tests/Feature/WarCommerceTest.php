<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Exceptions\ApiException;
use App\Mail\OtpMail;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\OrderExpirationService;
use App\Services\Payment\MockPaymentGateway;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class WarCommerceTest extends TestCase
{
    use RefreshDatabase;

    public function test_complete_auth_register_otp_verification_and_login(): void
    {
        Mail::fake();

        $registerRes = $this->postJson('/api/v1/auth/register', [
            'name' => 'Budi Santoso',
            'email' => 'budi@example.com',
            'phone' => '081234567899',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ]);

        $registerRes->assertStatus(201)
            ->assertJsonPath('data.requires_otp_verification', true);

        $sentCode = null;
        Mail::assertQueued(OtpMail::class, function (OtpMail $mail) use (&$sentCode): bool {
            $sentCode = $mail->code;

            return $mail->hasTo('budi@example.com');
        });

        // Unverified login must be rejected
        $this->postJson('/api/v1/auth/login', [
            'email' => 'budi@example.com',
            'password' => 'Secret123!',
        ])->assertStatus(403);

        // Verify OTP
        $verifyRes = $this->postJson('/api/v1/auth/verify-otp', [
            'email' => 'budi@example.com',
            'code' => $sentCode,
        ]);

        $verifyRes->assertStatus(200)
            ->assertJsonStructure(['data' => ['token', 'user']]);
    }

    public function test_rbac_boundaries_for_user_admin_and_owner(): void
    {
        $buyer = User::factory()->create(['role' => UserRole::User]);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);

        // User cannot access admin or owner routes
        $this->actingAs($buyer)->getJson('/api/v1/admin/products')->assertStatus(403);
        $this->actingAs($buyer)->getJson('/api/v1/owner/analytics')->assertStatus(403);

        // Admin can access admin routes, cannot access owner routes
        $this->actingAs($admin)->getJson('/api/v1/admin/products')->assertStatus(200);
        $this->actingAs($admin)->getJson('/api/v1/owner/analytics')->assertStatus(403);

        // Owner can access both admin and owner routes
        $this->actingAs($owner)->getJson('/api/v1/admin/products')->assertStatus(200);
        $this->actingAs($owner)->getJson('/api/v1/owner/analytics')->assertStatus(200);
    }

    public function test_war_checkout_qris_enforces_stock_and_restores_on_expiration(): void
    {
        $buyer1 = User::factory()->create();
        $buyer2 = User::factory()->create();

        $address1 = $this->createAddress($buyer1);
        $address2 = $this->createAddress($buyer2);

        $product = Product::create([
            'name' => 'Limited Drop Shoes',
            'slug' => 'limited-drop-shoes',
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'LDS-42',
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Flash Drop 1',
            'slug' => 'flash-drop-1',
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);

        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 250000,
            'allocated_stock' => 1,
            'remaining_stock' => 1,
            'max_qty_per_user' => 1,
        ]);

        $this->actingAs($buyer1)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        // COD must be blocked for this war event
        $this->actingAs($buyer1)->postJson('/api/v1/checkout', [
            'address_id' => $address1->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(422);

        $checkoutRes = $this->actingAs($buyer1)->withHeader('Idempotency-Key', 'idem-123')->postJson('/api/v1/checkout', [
            'address_id' => $address1->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);

        $checkoutRes->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value)
            ->assertJsonPath('data.payment.payment_type', 'qris');

        // Idempotent retry returns the exact same order
        $retryRes = $this->actingAs($buyer1)->withHeader('Idempotency-Key', 'idem-123')->postJson('/api/v1/checkout', [
            'address_id' => $address1->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $retryRes->assertStatus(201)
            ->assertJsonPath('data.id', $checkoutRes->json('data.id'));

        $this->assertSame(0, $warItem->fresh()->remaining_stock);

        // Buyer 2 tries to add remaining stock -> 409 Out of Stock
        $this->actingAs($buyer2)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(409);

        // Simulate time passing past 15-min payment deadline -> stock returns to 1
        $orderId = (int) $checkoutRes->json('data.id');
        $this->travel(16)->minutes();
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->travelBack();
        $this->assertSame(1, $warItem->fresh()->remaining_stock);

        // Buyer 2 checks out via Bank VA
        $this->actingAs($buyer2)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $vaRes = $this->actingAs($buyer2)->postJson('/api/v1/checkout', [
            'address_id' => $address2->id,
            'payment_method' => 'va',
            'bank_code' => 'bca',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);

        $vaRes->assertStatus(201)->assertJsonPath('data.payment.bank_code', 'bca');
    }

    public function test_admin_can_block_cod_and_verify_payment_simulation(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Regular Hoodie',
            'slug' => 'regular-hoodie',
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'RH-L',
            'name' => 'Size L',
            'price' => 200000,
            'weight_gram' => 600,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        // Regular COD works before block
        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(201)->assertJsonPath('data.status', OrderStatus::Processing->value);

        // Admin blocks COD for buyer
        $this->actingAs($admin)->patchJson("/api/v1/admin/users/{$buyer->id}/cod-block", [
            'is_cod_blocked' => true,
            'reason' => 'COD fiktif',
        ])->assertStatus(200);

        $this->assertTrue($buyer->fresh()->is_cod_blocked);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(403);

        // QRIS still works and can be settled via sandbox simulation
        $qrisRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $qrisRes->assertStatus(201)->assertJsonPath('data.status', OrderStatus::PendingPayment->value);

        $orderNumber = $qrisRes->json('data.order_number');
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);
    }

    public function test_simulate_pay_is_rejected_when_simulation_disabled(): void
    {
        config(['wardrop.allow_payment_simulation' => false]);

        $buyer = User::factory()->create();

        $this->actingAs($buyer)->postJson('/api/v1/orders/WAR-000000/simulate-pay')
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'SIMULATION_DISABLED');
    }

    public function test_webhook_settlement_requires_exact_amount_and_is_idempotent(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create(['name' => 'Hoodie', 'slug' => 'hoodie-wh', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'HD-WH', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 600, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201);
        $orderNumber = $checkoutRes->json('data.order_number');
        $total = (int) $checkoutRes->json('data.total_amount');

        // Wrong amount must be rejected and the order stays unpaid
        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $orderNumber,
            'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
            'gross_amount' => (string) ($total - 1000),
        ])->assertStatus(422)->assertJsonPath('error_code', 'AMOUNT_MISMATCH');
        $this->assertSame(OrderStatus::PendingPayment, Order::query()->where('order_number', $orderNumber)->firstOrFail()->status);

        // Missing amount must be rejected too
        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $orderNumber,
            'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
        ])->assertStatus(422)->assertJsonPath('error_code', 'AMOUNT_MISSING');

        // Exact amount settles the order; a duplicate webhook stays paid (idempotent)
        $payload = [
            'order_id' => $orderNumber,
            'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
            'gross_amount' => number_format($total, 2, '.', ''),
        ];
        $this->postJson('/api/v1/webhooks/midtrans', $payload)
            ->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);
        $this->postJson('/api/v1/webhooks/midtrans', $payload)
            ->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);
    }

    public function test_war_stock_never_oversells_when_many_buyers_compete(): void
    {
        $product = Product::create(['name' => 'Drop Shoes', 'slug' => 'drop-shoes', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'DS-42', 'name' => 'Size 42', 'price' => 500000,
            'weight_gram' => 800, 'stock_regular' => 50, 'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Contention Drop', 'slug' => 'contention-drop',
            'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);
        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 250000, 'allocated_stock' => 3,
            'remaining_stock' => 3, 'max_qty_per_user' => 1,
        ]);

        $succeeded = 0;
        $rejected = 0;
        for ($i = 0; $i < 10; $i++) {
            $buyer = User::factory()->create();
            $address = $this->createAddress($buyer);

            $addRes = $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
                'product_variant_id' => $variant->id,
                'war_event_item_id' => $warItem->id,
                'qty' => 1,
            ]);
            if ($addRes->status() !== 201) {
                $rejected++;
                continue;
            }

            $res = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
                'address_id' => $address->id,
                'payment_method' => 'qris',
                'courier_code' => 'jne',
                'courier_service' => 'REG',
            ]);
            if ($res->status() === 201) {
                $succeeded++;
            } else {
                $rejected++;
            }
        }

        $this->assertSame(3, $succeeded);
        $this->assertSame(7, $rejected);
        $this->assertSame(0, $warItem->fresh()->remaining_stock);
        $this->assertSame(3, Order::query()->where('war_event_id', $warEvent->id)->count());
    }

    public function test_catalog_products_survive_cache_round_trip(): void
    {
        // Regression: caching the paginator object broke JSON serialization
        // (__PHP_Incomplete_Class_Name) and emptied the landing catalog.
        config(['cache.default' => 'file']);

        $product = Product::create(['name' => 'Cache Hoodie', 'slug' => 'cache-hoodie', 'is_active' => true]);
        $product->variants()->create([
            'sku' => 'CH-1', 'name' => 'Size L', 'price' => 150000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $this->getJson('/api/v1/products')->assertStatus(200);
        $second = $this->getJson('/api/v1/products');
        $second->assertStatus(200)
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.data.0.name', 'Cache Hoodie')
            ->assertJsonPath('data.data.0.variants.0.sku', 'CH-1');

        $this->getJson('/api/v1/products/cache-hoodie')->assertStatus(200);
        $this->getJson('/api/v1/products/cache-hoodie')
            ->assertStatus(200)
            ->assertJsonPath('data.name', 'Cache Hoodie');

        // War events: nested items must stay a JSON list after a cache hit,
        // otherwise the frontend crashes with "event.items.map is not a function".
        $warEvent = WarEvent::create([
            'title' => 'Cache Drop', 'slug' => 'cache-drop',
            'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);
        $warEvent->items()->create([
            'product_variant_id' => $product->variants()->firstOrFail()->id,
            'war_price' => 100000, 'allocated_stock' => 5,
            'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);

        $this->getJson('/api/v1/war-events')->assertStatus(200);
        $warSecond = $this->getJson('/api/v1/war-events');
        $warSecond->assertStatus(200);
        $items = $warSecond->json('data.0.items');
        $this->assertIsArray($items);
        $this->assertSame(100000, $items[0]['war_price']);
    }

    public function test_admin_can_delete_war_event_without_orders_but_not_with_orders(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $this->createAddress($buyer);

        $product = Product::create(['name' => 'Delete Drop', 'slug' => 'delete-drop', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'DD-1', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 500, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $makeEvent = function (string $slug) use ($variant): WarEvent {
            $event = WarEvent::create([
                'title' => "Event {$slug}", 'slug' => $slug,
                'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
                'allow_cod' => false, 'payment_timeout_minutes' => 15,
                'status' => WarEventStatus::Active,
            ]);
            $event->items()->create([
                'product_variant_id' => $variant->id, 'war_price' => 100000,
                'allocated_stock' => 5, 'remaining_stock' => 5, 'max_qty_per_user' => 1,
            ]);

            return $event;
        };

        // No orders yet: delete succeeds.
        $empty = $makeEvent('delete-empty');
        $this->actingAs($admin)->deleteJson("/api/v1/admin/war-events/{$empty->id}")->assertStatus(200);
        $this->assertDatabaseMissing('war_events', ['id' => $empty->id]);

        // With an order: delete is blocked.
        $sold = $makeEvent('delete-sold');
        $soldItem = $sold->items()->firstOrFail();
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'war_event_item_id' => $soldItem->id, 'qty' => 1,
        ])->assertStatus(201);
        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'payment_method' => 'qris', 'address_id' => $buyer->addresses()->firstOrFail()->id,
            'courier_code' => 'jne', 'courier_service' => 'REG',
        ])->assertStatus(201);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/war-events/{$sold->id}")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'EVENT_HAS_ORDERS');
        $this->assertDatabaseHas('war_events', ['id' => $sold->id]);
    }

    public function test_war_event_update_adjusts_remaining_stock_by_allocation_delta(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $product = Product::create(['name' => 'Delta Drop', 'slug' => 'delta-drop', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'DL-1', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 500, 'stock_regular' => 50, 'is_active' => true,
        ]);

        $event = WarEvent::create([
            'title' => 'Delta Event', 'slug' => 'delta-event',
            'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);
        // 10 allocated, 3 sold → 7 remaining.
        $item = $event->items()->create([
            'product_variant_id' => $variant->id, 'war_price' => 100000,
            'allocated_stock' => 10, 'remaining_stock' => 7, 'max_qty_per_user' => 1,
        ]);

        // Raise allocation 10 → 15: remaining must move 7 → 12 (sold stays 3).
        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'items' => [[
                'id' => $item->id, 'product_variant_id' => $variant->id,
                'war_price' => 100000, 'allocated_stock' => 15, 'max_qty_per_user' => 1,
            ]],
        ])->assertStatus(200);
        $this->assertSame(12, $item->fresh()->remaining_stock);

        // Lower allocation below sold (3) is rejected.
        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'items' => [[
                'id' => $item->id, 'product_variant_id' => $variant->id,
                'war_price' => 100000, 'allocated_stock' => 2, 'max_qty_per_user' => 1,
            ]],
        ])->assertStatus(422)->assertJsonPath('error_code', 'ALLOCATION_BELOW_SOLD');
        $this->assertSame(15, $item->fresh()->allocated_stock);
    }

    public function test_war_event_update_removes_items_left_out_of_payload(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $product = Product::create(['name' => 'Trim Drop', 'slug' => 'trim-drop', 'is_active' => true]);
        $variantA = $product->variants()->create([
            'sku' => 'TR-A', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 500, 'stock_regular' => 10, 'is_active' => true,
        ]);
        $variantB = $product->variants()->create([
            'sku' => 'TR-B', 'name' => 'Size XL', 'price' => 210000,
            'weight_gram' => 520, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $event = WarEvent::create([
            'title' => 'Trim Event', 'slug' => 'trim-event',
            'start_at' => now()->addDay(), 'end_at' => now()->addDays(2),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Scheduled,
        ]);
        $itemA = $event->items()->create([
            'product_variant_id' => $variantA->id, 'war_price' => 100000,
            'allocated_stock' => 5, 'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);
        $itemB = $event->items()->create([
            'product_variant_id' => $variantB->id, 'war_price' => 110000,
            'allocated_stock' => 5, 'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);

        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'items' => [[
                'id' => $itemA->id, 'product_variant_id' => $variantA->id,
                'war_price' => 100000, 'allocated_stock' => 5, 'max_qty_per_user' => 1,
            ]],
        ])->assertStatus(200);

        $this->assertDatabaseHas('war_event_items', ['id' => $itemA->id]);
        $this->assertDatabaseMissing('war_event_items', ['id' => $itemB->id]);
    }

    public function test_gateway_charge_failure_after_commit_restores_stock_and_cancels_order(): void
    {
        $this->app->instance(MockPaymentGateway::class, new class extends MockPaymentGateway
        {
            public function charge(Order $order, PaymentMethod $method, ?string $bankCode = null): array
            {
                throw new ApiException('Gateway down.', 'PAYMENT_GATEWAY_FAILED', 502);
            }
        });

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create(['name' => 'Hoodie', 'slug' => 'hoodie-fail', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'HD-FAIL', 'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 600, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'qty' => 2,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(502);

        // Stock is fully restored and the half-created order is cancelled
        $this->assertSame(10, $variant->fresh()->stock_regular);
        $order = Order::query()->where('user_id', $buyer->id)->firstOrFail();
        $this->assertSame(OrderStatus::Cancelled, $order->status);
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
