<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\PaymentStatus;
use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Mail\OtpMail;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * Regression tests for the 2026-12-05 backend audit fixes.
 */
class BackendAuditRegressionTest extends TestCase
{
    use RefreshDatabase;

    public function test_webhook_cancel_after_settlement_does_not_cancel_paid_order_or_restore_stock(): void
    {
        [$buyer, $address, $variant] = $this->makeBuyerWithProduct(stock: 10);

        $order = $this->checkoutQris($buyer, $address, $variant);
        $this->assertSame(9, $variant->fresh()->stock_regular);

        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $order['order_number'],
            'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
            'gross_amount' => number_format($order['total_amount'], 2, '.', ''),
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);

        // Late / replayed cancel must not undo the paid order.
        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $order['order_number'],
            'transaction_status' => 'cancel',
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);

        $fresh = Order::query()->with('payment')->where('order_number', $order['order_number'])->firstOrFail();
        $this->assertSame(OrderStatus::Paid, $fresh->status);
        $this->assertSame(PaymentStatus::Paid, $fresh->payment->status);
        $this->assertSame(9, $variant->fresh()->stock_regular);
    }

    public function test_unsigned_webhook_is_rejected_outside_local_and_testing_when_driver_is_mock(): void
    {
        [$buyer, $address, $variant] = $this->makeBuyerWithProduct(stock: 10);
        $order = $this->checkoutQris($buyer, $address, $variant);

        // Simulate a production deploy that forgot PAYMENT_DRIVER=midtrans.
        $this->app->detectEnvironment(fn (): string => 'production');

        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $order['order_number'],
            'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
            'gross_amount' => number_format($order['total_amount'], 2, '.', ''),
        ])->assertStatus(403)->assertJsonPath('error_code', 'INVALID_SIGNATURE');

        $this->assertSame(
            OrderStatus::PendingPayment,
            Order::query()->where('order_number', $order['order_number'])->firstOrFail()->status,
        );
    }

    public function test_payment_raw_webhook_payload_is_never_exposed_in_api_responses(): void
    {
        [$buyer, $address, $variant] = $this->makeBuyerWithProduct(stock: 10);
        $order = $this->checkoutQris($buyer, $address, $variant);

        $this->assertArrayNotHasKey('raw_webhook_payload', $order['payment']);

        $show = $this->actingAs($buyer)->getJson("/api/v1/orders/{$order['order_number']}");
        $show->assertStatus(200);
        $this->assertArrayNotHasKey('raw_webhook_payload', $show->json('data.payment'));
    }

    public function test_register_duplicate_email_or_phone_in_different_format_is_422_not_500(): void
    {
        Mail::fake();

        $this->postJson('/api/v1/auth/register', [
            'name' => 'Budi Santoso',
            'email' => 'budi@example.com',
            'phone' => '081234567899',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(201);

        // Same email, different case.
        $this->postJson('/api/v1/auth/register', [
            'name' => 'Budi Lain',
            'email' => 'BUDI@example.com',
            'phone' => '081234567800',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(422);

        // Same phone, 62-prefixed instead of 0-prefixed.
        $this->postJson('/api/v1/auth/register', [
            'name' => 'Budi Lain',
            'email' => 'budi2@example.com',
            'phone' => '6281234567899',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(422);
    }

    public function test_password_change_revokes_other_tokens_but_keeps_current(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $current = $user->createToken('current');
        $other = $user->createToken('other-device');

        $this->withHeader('Authorization', 'Bearer '.$current->plainTextToken)
            ->putJson('/api/v1/me/password', [
                'current_password' => 'Secret123!',
                'password' => 'NewSecret123!',
                'password_confirmation' => 'NewSecret123!',
            ])->assertStatus(200);

        $this->assertSame(1, $user->tokens()->count());
        $this->assertSame($current->accessToken->id, $user->tokens()->firstOrFail()->id);
        $this->assertNull(\Laravel\Sanctum\PersonalAccessToken::findToken($other->plainTextToken));

        // forgetGuards: the test app reuses guard instances between calls,
        // which would otherwise keep the previously resolved user.
        $this->app->make('auth')->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$other->plainTextToken)
            ->getJson('/api/v1/me')->assertStatus(401);

        $this->app->make('auth')->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$current->plainTextToken)
            ->getJson('/api/v1/me')->assertStatus(200);
    }

    public function test_admin_marking_order_paid_syncs_paid_at_and_payment_status(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        [$buyer, $address, $variant] = $this->makeBuyerWithProduct(stock: 10);
        $order = $this->checkoutQris($buyer, $address, $variant);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'paid'])
            ->assertStatus(200);

        $fresh = Order::query()->with('payment')->findOrFail($order['id']);
        $this->assertSame(OrderStatus::Paid, $fresh->status);
        $this->assertNotNull($fresh->paid_at);
        $this->assertSame(PaymentStatus::Paid, $fresh->payment->status);
        $this->assertNotNull($fresh->payment->paid_at);
    }

    public function test_admin_cannot_silently_expire_order_before_payment_deadline(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        [$buyer, $address, $variant] = $this->makeBuyerWithProduct(stock: 10);
        $order = $this->checkoutQris($buyer, $address, $variant);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'expired'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'ORDER_NOT_RELEASABLE');

        $this->assertSame(OrderStatus::PendingPayment, Order::query()->findOrFail($order['id'])->status);
        $this->assertSame(9, $variant->fresh()->stock_regular);
    }

    public function test_admin_product_update_with_duplicate_sku_is_422_not_500(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $productA = Product::create(['name' => 'Produk A', 'slug' => 'produk-a', 'is_active' => true]);
        $productA->variants()->create([
            'sku' => 'AAA-1', 'name' => 'Size L', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $productB = Product::create(['name' => 'Produk B', 'slug' => 'produk-b', 'is_active' => true]);
        $variantB = $productB->variants()->create([
            'sku' => 'BBB-1', 'name' => 'Size L', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $this->actingAs($admin)->putJson("/api/v1/admin/products/{$productB->id}", [
            'variants' => [[
                'id' => $variantB->id,
                'sku' => 'aaa-1',
                'name' => 'Size L',
                'price' => 100000,
                'weight_gram' => 500,
                'stock_regular' => 5,
            ]],
        ])->assertStatus(422)->assertJsonPath('error_code', 'SKU_DUPLICATE');
    }

    public function test_war_event_update_rejects_invalid_window_and_stock_above_allocation(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $product = Product::create(['name' => 'Drop', 'slug' => 'drop-x', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'DRP-1', 'name' => 'Size 42', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $event = WarEvent::create([
            'title' => 'Drop X', 'slug' => 'drop-x-event',
            'start_at' => now()->addHour(), 'end_at' => now()->addHours(3),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Scheduled,
        ]);
        $item = $event->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 90000, 'allocated_stock' => 10,
            'remaining_stock' => 10, 'max_qty_per_user' => 1,
        ]);

        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'end_at' => now()->subHour()->toISOString(),
        ])->assertStatus(422)->assertJsonPath('error_code', 'INVALID_EVENT_WINDOW');

        $this->actingAs($admin)->putJson("/api/v1/admin/war-events/{$event->id}", [
            'items' => [[
                'id' => $item->id,
                'product_variant_id' => $variant->id,
                'war_price' => 90000,
                'allocated_stock' => 10,
                'remaining_stock' => 11,
                'max_qty_per_user' => 1,
            ]],
        ])->assertStatus(422)->assertJsonPath('error_code', 'STOCK_EXCEEDS_ALLOCATION');
    }

    public function test_otp_attempt_cap_still_enforced_after_locking_refactor(): void
    {
        Mail::fake();

        $this->postJson('/api/v1/auth/register', [
            'name' => 'Citra',
            'email' => 'citra@example.com',
            'phone' => '081234567801',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(201);

        $sentCode = null;
        Mail::assertQueued(OtpMail::class, function (OtpMail $mail) use (&$sentCode): bool {
            $sentCode = $mail->code;

            return $mail->hasTo('citra@example.com');
        });

        $wrong = $sentCode === '000000' ? '000001' : '000000';
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/verify-otp', [
                'email' => 'citra@example.com', 'code' => $wrong,
            ])->assertStatus(422);
        }

        // Even the correct code is now refused.
        $this->postJson('/api/v1/auth/verify-otp', [
            'email' => 'citra@example.com', 'code' => $sentCode,
        ])->assertStatus(422)->assertJsonPath('error_code', 'OTP_MAX_ATTEMPTS');
    }

    public function test_catalog_search_percent_is_not_a_match_all_wildcard(): void
    {
        $product = Product::create(['name' => 'Hoodie Biasa', 'slug' => 'hoodie-biasa', 'is_active' => true]);
        $product->variants()->create([
            'sku' => 'HB-1', 'name' => 'Size L', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $this->getJson('/api/v1/products?q='.urlencode('%'))
            ->assertStatus(200)
            ->assertJsonPath('data.total', 0);

        $this->getJson('/api/v1/products?q=Hoodie')
            ->assertStatus(200)
            ->assertJsonPath('data.total', 1);
    }

    private function makeBuyerWithProduct(int $stock): array
    {
        $buyer = User::factory()->create();
        $address = $buyer->addresses()->create([
            'label' => 'Rumah',
            'recipient_name' => $buyer->name,
            'phone' => $buyer->phone,
            'province' => 'DKI Jakarta',
            'city' => 'Jakarta Selatan',
            'district' => 'Setiabudi',
            'postal_code' => '12910',
            'full_address' => 'Jl. Sudirman No. 1',
            'is_default' => true,
        ]);

        $product = Product::create(['name' => 'Audit Hoodie', 'slug' => 'audit-hoodie-'.uniqid(), 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'AH-'.strtoupper(uniqid()),
            'name' => 'Size L', 'price' => 200000,
            'weight_gram' => 600, 'stock_regular' => $stock, 'is_active' => true,
        ]);

        return [$buyer, $address, $variant];
    }

    private function checkoutQris(User $buyer, $address, $variant): array
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'qty' => 1,
        ])->assertStatus(201);

        $res = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
        $res->assertStatus(201);

        return $res->json('data');
    }
}
