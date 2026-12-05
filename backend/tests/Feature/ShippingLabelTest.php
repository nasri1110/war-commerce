<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Services\StoreSettingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ShippingLabelTest extends TestCase
{
    use RefreshDatabase;

    public function test_cod_label_has_sender_recipient_weight_items_and_cod_amount(): void
    {
        app(StoreSettingService::class)->updateMany([
            'store_name' => 'WarDrop Official',
            'store_address' => 'Jl. Merdeka No. 10, Bandung',
        ]);

        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 2,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $checkoutRes->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::Processing->value);

        $orderId = (int) $checkoutRes->json('data.id');
        $totalAmount = (int) $checkoutRes->json('data.total_amount');

        $res = $this->actingAs($admin)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label");
        $res->assertStatus(200)
            ->assertJsonPath('data.order_id', $orderId)
            ->assertJsonPath('data.sender.name', 'WarDrop Official')
            ->assertJsonPath('data.sender.address', 'Jl. Merdeka No. 10, Bandung')
            ->assertJsonPath('data.recipient.name', $buyer->name)
            ->assertJsonPath('data.recipient.phone', $buyer->phone)
            ->assertJsonPath('data.recipient.city', 'Jakarta Selatan')
            ->assertJsonPath('data.recipient.postal_code', '12910')
            ->assertJsonPath('data.courier.code', 'jne')
            ->assertJsonPath('data.courier.service', 'REG')
            ->assertJsonPath('data.courier.label', 'JNE REG')
            ->assertJsonPath('data.total_weight_gram', 1200)
            ->assertJsonPath('data.billable_weight_kg', 2)
            ->assertJsonPath('data.item_count', 2)
            ->assertJsonPath('data.items.0.product_name', 'Label Hoodie')
            ->assertJsonPath('data.items.0.variant_name', 'Size L')
            ->assertJsonPath('data.items.0.qty', 2)
            ->assertJsonPath('data.items.0.weight_gram', 600)
            ->assertJsonPath('data.items.0.total_weight_gram', 1200)
            ->assertJsonPath('data.payment.method', 'cod')
            ->assertJsonPath('data.payment.is_cod', true)
            ->assertJsonPath('data.payment.cod_amount_due', $totalAmount)
            ->assertJsonPath('data.totals.subtotal', 400000)
            ->assertJsonPath('data.totals.total_amount', $totalAmount);

        $this->assertStringContainsString('Jl. Sudirman No. 1', (string) $res->json('data.recipient.address_line'));
        $this->assertStringContainsString('Jakarta Selatan', (string) $res->json('data.recipient.address_line'));
        $this->assertNotEmpty($res->json('data.order_number'));
        $this->assertNotEmpty($res->json('data.order_date'));
    }

    public function test_non_cod_paid_label_has_no_cod_amount(): void
    {
        $buyer = User::factory()->create();
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $checkoutRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jnt',
            'courier_service' => 'EZ',
        ]);
        $checkoutRes->assertStatus(201);

        $orderId = (int) $checkoutRes->json('data.id');
        $orderNumber = (string) $checkoutRes->json('data.order_number');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);

        // Owner juga boleh mengambil label (grup admin/owner).
        $res = $this->actingAs($owner)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label");
        $res->assertStatus(200)
            ->assertJsonPath('data.payment.method', 'qris')
            ->assertJsonPath('data.payment.is_cod', false)
            ->assertJsonPath('data.payment.cod_amount_due', null)
            ->assertJsonPath('data.courier.label', 'J&T Express EZ')
            ->assertJsonPath('data.total_weight_gram', 600)
            ->assertJsonPath('data.billable_weight_kg', 1)
            // Default pengirim dari StoreSettingService::DEFAULTS.
            ->assertJsonPath('data.sender.name', 'WarDrop');
    }

    public function test_unpaid_and_dead_statuses_are_rejected_with_clear_code(): void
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

        $this->actingAs($admin)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'LABEL_NOT_AVAILABLE');

        $order = Order::query()->findOrFail($orderId);
        foreach ([OrderStatus::PendingApproval, OrderStatus::Cancelled, OrderStatus::Expired, OrderStatus::Rejected] as $status) {
            $order->update(['status' => $status]);

            $this->actingAs($admin)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label")
                ->assertStatus(422)
                ->assertJsonPath('error_code', 'LABEL_NOT_AVAILABLE');
        }

        // Status akhir yang sudah dikirim/selesai tetap boleh dicetak ulang.
        foreach ([OrderStatus::Shipped, OrderStatus::Completed] as $status) {
            $order->update(['status' => $status]);

            $this->actingAs($admin)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label")
                ->assertStatus(200)
                ->assertJsonPath('data.status', $status->value);
        }
    }

    public function test_buyer_and_guest_cannot_access_label_endpoint(): void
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
        $checkoutRes->assertStatus(201);

        $orderId = (int) $checkoutRes->json('data.id');

        // Pembeli pemilik pesanan pun tidak bisa memakai endpoint admin ini.
        $this->actingAs($buyer)->getJson("/api/v1/admin/orders/{$orderId}/shipping-label")
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'FORBIDDEN_ROLE');

        $this->actingAs($buyer)->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => [$orderId],
        ])->assertStatus(403);
    }

    public function test_guest_cannot_access_label_endpoint(): void
    {
        // Tanpa actingAs: autentikasi menolak sebelum lookup pesanan.
        $this->getJson('/api/v1/admin/orders/1/shipping-label')
            ->assertStatus(401);

        $this->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => [1],
        ])->assertStatus(401);
    }

    public function test_batch_labels_report_ineligible_and_missing_orders(): void
    {
        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $address = $this->createAddress($buyer);
        $variant = $this->createVariant();

        // Order COD (processing, memenuhi syarat).
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);
        $codRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'cod',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $codRes->assertStatus(201);
        $codOrderId = (int) $codRes->json('data.id');

        // Order QRIS belum dibayar (pending_payment, tidak memenuhi syarat).
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);
        $pendingRes = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $pendingRes->assertStatus(201);
        $pendingOrderId = (int) $pendingRes->json('data.id');

        $res = $this->actingAs($admin)->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => [$codOrderId, $pendingOrderId, 999999, $codOrderId],
        ]);

        $res->assertStatus(200)
            ->assertJsonCount(1, 'data.labels')
            ->assertJsonPath('data.labels.0.order_id', $codOrderId)
            ->assertJsonCount(2, 'data.rejected')
            ->assertJsonPath('data.rejected.0.order_id', $pendingOrderId)
            ->assertJsonPath('data.rejected.0.error_code', 'LABEL_NOT_AVAILABLE')
            ->assertJsonPath('data.rejected.1.order_id', 999999)
            ->assertJsonPath('data.rejected.1.error_code', 'ORDER_NOT_FOUND');
    }

    public function test_batch_labels_validation_limits(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($admin)->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => [],
        ])->assertStatus(422);

        $this->actingAs($admin)->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => range(1, 51),
        ])->assertStatus(422);

        $this->actingAs($admin)->postJson('/api/v1/admin/orders/shipping-labels', [
            'order_ids' => ['bukan-angka'],
        ])->assertStatus(422);
    }

    public function test_owner_can_update_store_identity_settings(): void
    {
        $owner = User::factory()->create(['role' => UserRole::Owner]);

        $this->actingAs($owner)->getJson('/api/v1/owner/settings')
            ->assertStatus(200)
            ->assertJsonPath('data.store_name', 'WarDrop')
            ->assertJsonPath('data.store_address', '');

        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'store_name' => 'WarDrop Bandung',
            'store_address' => 'Jl. Asia Afrika No. 8, Bandung',
        ])->assertStatus(200)
            ->assertJsonPath('data.store_name', 'WarDrop Bandung')
            ->assertJsonPath('data.store_address', 'Jl. Asia Afrika No. 8, Bandung');
    }

    private function createVariant()
    {
        $product = Product::create([
            'name' => 'Label Hoodie',
            'slug' => 'label-hoodie-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'LBL-'.uniqid(),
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
