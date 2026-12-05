<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\OrderExpirationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WarApprovalModeTest extends TestCase
{
    use RefreshDatabase;

    public function test_approval_checkout_creates_pending_approval_without_charge_or_stock_reserve(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $res = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingApproval->value)
            ->assertJsonPath('data.expires_at', null);

        // Stok war tidak berkurang dan belum ada charge ke gateway
        // (record pembayaran pending ada, tapi external_id masih kosong).
        $this->assertSame(1, $warItem->fresh()->remaining_stock);
        $order = Order::query()->with('payment')->findOrFail($res->json('data.id'));
        $this->assertNotNull($order->payment);
        $this->assertNull($order->payment->external_id);
        $this->assertNull($order->payment->qris_string);
    }

    public function test_second_checkout_by_same_user_does_not_duplicate_queue_entry(): void
    {
        // max_qty 2 agar CO kedua lolos validasi keranjang dan benar-benar
        // menguji penjaga ALREADY_IN_QUEUE di checkout.
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario(maxQty: 2);

        $this->checkoutApproval($buyer, $address, $variant, $warItem)->assertStatus(201);

        // CO kedua (keranjang baru) ditolak rapi, bukan menggandakan antrean.
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(409)->assertJsonPath('error_code', 'ALREADY_IN_QUEUE');

        $this->assertSame(1, Order::query()->where('status', OrderStatus::PendingApproval->value)->count());
    }

    public function test_approve_reserves_stock_creates_charge_and_starts_payment_timer(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        $approveRes = $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve");

        $approveRes->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value);

        $this->assertSame(0, $warItem->fresh()->remaining_stock);

        $order = Order::query()->with('payment')->findOrFail($orderId);
        $this->assertNotNull($order->expires_at);
        // QRIS default dinamis 10 menit (event timeout = default schema 15).
        $this->assertEqualsWithDelta(now()->addMinutes(10)->timestamp, $order->expires_at->timestamp, 5);
        // Charge mock gateway sudah dibuat.
        $this->assertNotNull($order->payment->external_id);

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'order.approved',
            'subject_id' => (string) $orderId,
        ]);
    }

    public function test_approve_va_uses_fifteen_minute_default_and_event_timeout_overrides(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $orderId = (int) $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'va',
            'bank_code' => 'bca',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        $order = Order::query()->findOrFail($orderId);
        $this->assertEqualsWithDelta(now()->addMinutes(15)->timestamp, $order->expires_at->timestamp, 5);
    }

    public function test_approve_when_stock_already_held_is_rejected(): void
    {
        [$buyer1, $address1, $variant, $warItem] = $this->makeApprovalScenario();
        $buyer2 = User::factory()->create();
        $address2 = $this->createAddress($buyer2);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $firstId = (int) $this->checkoutApproval($buyer1, $address1, $variant, $warItem)->json('data.id');
        $secondId = (int) $this->checkoutApproval($buyer2, $address2, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$firstId}/approve")->assertStatus(200);

        // Stok 1 sudah dipegang pemenang pertama.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$secondId}/approve")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'OUT_OF_STOCK');

        $this->assertSame(OrderStatus::PendingApproval, Order::query()->findOrFail($secondId)->status);
    }

    public function test_reject_does_not_touch_stock_and_records_reason(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/reject", [
            'reason' => 'Akun terindikasi bot',
        ])->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Rejected->value)
            ->assertJsonPath('data.rejection_reason', 'Akun terindikasi bot');

        $this->assertSame(1, $warItem->fresh()->remaining_stock);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'order.rejected',
            'subject_id' => (string) $orderId,
        ]);

        // Setelah ditolak, pembeli boleh ikut antrean lagi.
        $this->checkoutApproval($buyer, $address, $variant, $warItem)->assertStatus(201);
    }

    public function test_expired_approved_order_releases_stock_and_next_in_queue_can_be_approved(): void
    {
        [$buyer1, $address1, $variant, $warItem] = $this->makeApprovalScenario();
        $buyer2 = User::factory()->create();
        $address2 = $this->createAddress($buyer2);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $firstId = (int) $this->checkoutApproval($buyer1, $address1, $variant, $warItem)->json('data.id');
        $secondId = (int) $this->checkoutApproval($buyer2, $address2, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$firstId}/approve")->assertStatus(200);
        $this->assertSame(0, $warItem->fresh()->remaining_stock);

        // Pemenang pertama tidak membayar sampai batas QRIS 10 menit lewat.
        $this->travel(11)->minutes();
        app(OrderExpirationService::class)->releaseOrder($firstId, OrderStatus::Expired);
        $this->travelBack();

        $this->assertSame(1, $warItem->fresh()->remaining_stock);
        $this->assertSame(OrderStatus::Expired, Order::query()->findOrFail($firstId)->status);

        // Admin bisa approve antrean berikutnya.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$secondId}/approve")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value);
        $this->assertSame(0, $warItem->fresh()->remaining_stock);
    }

    public function test_approve_and_reject_require_admin_role_and_pending_status(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        // Pembeli tidak bisa approve/reject ordernya sendiri.
        $this->actingAs($buyer)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(403);
        $this->actingAs($buyer)->postJson("/api/v1/admin/orders/{$orderId}/reject")->assertStatus(403);

        // Approve ganda: yang kedua ditolak karena status sudah berubah.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'ORDER_NOT_PENDING_APPROVAL');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/reject")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'ORDER_NOT_PENDING_APPROVAL');

        // Stok hanya ter-reserve sekali.
        $this->assertSame(0, $warItem->fresh()->remaining_stock);
    }

    public function test_approval_queue_is_fifo_and_buyer_sees_own_position(): void
    {
        [$buyer1, $address1, $variant, $warItem, $warEvent] = $this->makeApprovalScenario();
        $buyer2 = User::factory()->create();
        $address2 = $this->createAddress($buyer2);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $first = $this->checkoutApproval($buyer1, $address1, $variant, $warItem);
        $second = $this->checkoutApproval($buyer2, $address2, $variant, $warItem);

        $queueRes = $this->actingAs($admin)->getJson("/api/v1/admin/war-events/{$warEvent->id}/approvals");
        $queueRes->assertStatus(200);
        $ids = collect($queueRes->json('data.data'))->pluck('id')->all();
        $this->assertSame([(int) $first->json('data.id'), (int) $second->json('data.id')], $ids);
        $this->assertSame(1, $queueRes->json('meta.event_items.0.remaining_stock'));

        $this->actingAs($buyer2)->getJson('/api/v1/orders/'.$second->json('data.order_number'))
            ->assertStatus(200)
            ->assertJsonPath('data.approval_queue_position', 2);
    }

    public function test_approval_queue_cap_is_enforced(): void
    {
        config(['wardrop.approval_queue_max' => 2]);

        [$buyer1, $address1, $variant, $warItem] = $this->makeApprovalScenario();
        $buyer2 = User::factory()->create();
        $buyer3 = User::factory()->create();

        $this->checkoutApproval($buyer1, $address1, $variant, $warItem)->assertStatus(201);
        $this->checkoutApproval($buyer2, $this->createAddress($buyer2), $variant, $warItem)->assertStatus(201);

        $address3 = $this->createAddress($buyer3);
        $this->actingAs($buyer3)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer3)->postJson('/api/v1/checkout', [
            'address_id' => $address3->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(422)->assertJsonPath('error_code', 'APPROVAL_QUEUE_FULL');
    }

    public function test_approval_cod_goes_to_processing_after_approve(): void
    {
        // COD war butuh setting global + allow_cod event (guardrail yang sama
        // seperti mode direct).
        app(\App\Services\StoreSettingService::class)->updateMany(['cod_allowed_during_war' => true]);

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario(allowCod: true);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $orderId = (int) $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertJsonPath('data.status', OrderStatus::PendingApproval->value)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Processing->value)
            ->assertJsonPath('data.expires_at', null);

        $this->assertSame(0, $warItem->fresh()->remaining_stock);
    }

    public function test_pending_approval_order_cannot_be_paid_before_approval(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();

        $orderNumber = $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.order_number');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'ORDER_PENDING_APPROVAL');
    }

    public function test_direct_mode_event_still_charges_immediately(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Direct Drop',
            'slug' => 'direct-drop',
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'DD-1',
            'name' => 'Default',
            'price' => 300000,
            'weight_gram' => 500,
            'stock_regular' => 5,
            'is_active' => true,
        ]);

        // Tanpa checkout_mode eksplisit: default direct (perilaku lama).
        $warEvent = WarEvent::create([
            'title' => 'Direct Flash',
            'slug' => 'direct-flash',
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);
        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 200000,
            'allocated_stock' => 1,
            'remaining_stock' => 1,
            'max_qty_per_user' => 1,
        ]);

        $this->assertSame(WarCheckoutMode::Direct, $warEvent->fresh()->checkout_mode);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value);

        $this->assertSame(0, $warItem->fresh()->remaining_stock);
    }

    public function test_admin_can_create_approval_event_via_api(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $product = Product::create([
            'name' => 'Approval Drop',
            'slug' => 'approval-drop',
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'AD-1',
            'name' => 'Default',
            'price' => 300000,
            'weight_gram' => 500,
            'stock_regular' => 5,
            'is_active' => true,
        ]);

        $res = $this->actingAs($admin)->postJson('/api/v1/admin/war-events', [
            'title' => 'Approval Flash',
            'start_at' => now()->subMinutes(5)->toISOString(),
            'end_at' => now()->addHour()->toISOString(),
            'allow_cod' => false,
            'checkout_mode' => 'approval',
            'payment_timeout_minutes' => 15,
            'status' => 'active',
            'items' => [[
                'product_variant_id' => $variant->id,
                'war_price' => 200000,
                'allocated_stock' => 1,
                'max_qty_per_user' => 1,
            ]],
        ]);

        $res->assertStatus(201)->assertJsonPath('data.checkout_mode', 'approval');

        // Mode tidak valid ditolak validasi.
        $this->actingAs($admin)->postJson('/api/v1/admin/war-events', [
            'title' => 'Bad Mode',
            'start_at' => now()->toISOString(),
            'end_at' => now()->addHour()->toISOString(),
            'checkout_mode' => 'lottery',
            'status' => 'active',
            'items' => [[
                'product_variant_id' => $variant->id,
                'war_price' => 200000,
                'allocated_stock' => 1,
                'max_qty_per_user' => 1,
            ]],
        ])->assertStatus(422);
    }

    /**
     * Skenario dasar: event approval aktif, 1 produk, stok war 1.
     *
     * @return array{0: User, 1: mixed, 2: mixed, 3: mixed, 4: WarEvent}
     */
    private function makeApprovalScenario(bool $allowCod = false, int $maxQty = 1): array
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Approval Limited',
            'slug' => 'approval-limited-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'AL-'.uniqid(),
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Approval Flash Drop',
            'slug' => 'approval-flash-'.uniqid(),
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => $allowCod,
            'checkout_mode' => WarCheckoutMode::Approval,
            'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);

        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 250000,
            'allocated_stock' => 1,
            'remaining_stock' => 1,
            'max_qty_per_user' => $maxQty,
        ]);

        return [$buyer, $address, $variant, $warItem, $warEvent];
    }

    private function checkoutApproval(User $buyer, $address, $variant, $warItem)
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        return $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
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
