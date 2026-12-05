<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\RefundStatus;
use App\Enums\UserRole;
use App\Enums\WalletTransactionType;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Notifications\BuyerOrderRefund;
use App\Services\OrderExpirationService;
use App\Services\Payment\PaymentService;
use App\Services\WalletService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class RefundTest extends TestCase
{
    use RefreshDatabase;

    public function test_qris_refund_completes_cancels_order_and_restores_stock(): void
    {
        Notification::fake();

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        $this->assertSame(49, $variant->fresh()->stock_regular);

        app(PaymentService::class)->markAsPaid($orderId);
        $total = (int) Order::query()->findOrFail($orderId)->total_amount;

        $res = $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund", [
            'reason' => 'Pembeli berubah pikiran',
        ]);

        $res->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_amount', $total)
            ->assertJsonPath('data.refund_method', 'gateway')
            ->assertJsonPath('data.status', OrderStatus::Cancelled->value)
            ->assertJsonPath('data.payment.status', 'refunded');

        $this->assertStringStartsWith('MOCK-REF-', (string) $res->json('data.refund_reference'));
        $this->assertNotNull($res->json('data.refunded_at'));
        $this->assertSame(50, $variant->fresh()->stock_regular);

        $this->assertDatabaseHas('audit_logs', ['action' => 'order.refund_processing']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'order.refund_completed']);

        // In-app di tiap perubahan status; email ikut pada completed.
        Notification::assertSentToTimes($buyer, BuyerOrderRefund::class, 2);
        Notification::assertSentTo($buyer, BuyerOrderRefund::class, function ($notification, $channels) {
            $data = $notification->toDatabase($notification);

            return $data['refund_status'] === 'completed'
                && in_array('database', $channels, true)
                && in_array('mail', $channels, true);
        });
    }

    public function test_va_refund_requires_bank_account_then_succeeds_with_masking(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'va', ['bank_code' => 'bca']);
        app(PaymentService::class)->markAsPaid($orderId);
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        // Tanpa rekening: ditolak berkode.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_ACCOUNT_REQUIRED');

        // Pembeli mengisi rekening; respons hanya menampilkan masking.
        $accountRes = $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'bca',
            'account_number' => '1234567890',
            'account_name' => 'Budi Santoso',
        ]);

        $accountRes->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Pending->value)
            ->assertJsonPath('data.refund_account_bank', 'bca')
            ->assertJsonPath('data.refund_account_number_masked', '****7890');
        $accountRes->assertJsonMissingPath('data.refund_account_number');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_method', 'gateway')
            ->assertJsonPath('data.refund_account_number_masked', '****7890');
    }

    public function test_shipped_order_refund_is_rejected(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        app(PaymentService::class)->markAsPaid($orderId);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/ship", [
            'tracking_number' => 'JNE-123456789',
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_ALREADY_SHIPPED');
    }

    public function test_unpaid_order_refund_is_rejected(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_NOT_ELIGIBLE');
    }

    public function test_double_refund_is_rejected(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        app(PaymentService::class)->markAsPaid($orderId);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_ALREADY_COMPLETED');
    }

    public function test_gateway_failure_marks_failed_and_admin_can_retry(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        app(PaymentService::class)->markAsPaid($orderId);

        config(['wardrop.mock_refund_should_fail' => true]);

        $failed = $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund");
        $failed->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Failed->value)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);
        $this->assertNotEmpty($failed->json('data.refund_failure_reason'));
        $this->assertSame(49, $variant->fresh()->stock_regular);
        $this->assertDatabaseHas('audit_logs', ['action' => 'order.refund_failed']);

        config(['wardrop.mock_refund_should_fail' => false]);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.status', OrderStatus::Cancelled->value);
        $this->assertSame(50, $variant->fresh()->stock_regular);
    }

    public function test_cod_refund_to_store_credit_credits_wallet(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'cod');
        $order = Order::query()->findOrFail($orderId);
        $this->assertSame(OrderStatus::Processing, $order->status);

        // Belum memilih jalur: ditolak berkode.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_CHOICE_REQUIRED');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$order->order_number}/refund-choice", [
            'choice' => 'store_credit',
        ])->assertStatus(200)
            ->assertJsonPath('data.refund_method', 'store_credit')
            ->assertJsonPath('data.refund_status', RefundStatus::Pending->value);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_method', 'store_credit');

        $this->assertSame((int) $order->total_amount, (int) $buyer->fresh()->store_credit_balance);
        $this->assertDatabaseHas('wallet_transactions', [
            'user_id' => $buyer->id,
            'order_id' => $orderId,
            'type' => WalletTransactionType::Refund->value,
            'amount' => (int) $order->total_amount,
            'balance_after' => (int) $order->total_amount,
        ]);
    }

    public function test_cod_manual_transfer_requires_account_and_completes(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'cod');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-choice", [
            'choice' => 'manual_transfer',
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_ACCOUNT_REQUIRED');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'bri',
            'account_number' => '9876543210',
            'account_name' => 'Budi Santoso',
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund", [
            'refund_reference' => 'TRX-MANUAL-123',
        ])->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_method', 'manual_transfer')
            ->assertJsonPath('data.refund_reference', 'TRX-MANUAL-123');
    }

    public function test_refund_account_not_required_for_qris(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        app(PaymentService::class)->markAsPaid($orderId);
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'bca',
            'account_number' => '1234567890',
            'account_name' => 'Budi Santoso',
        ])->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_ACCOUNT_NOT_REQUIRED');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-choice", [
            'choice' => 'store_credit',
        ])->assertStatus(422)
            ->assertJsonPath('error_code', 'REFUND_CHOICE_NOT_APPLICABLE');
    }

    public function test_checkout_with_partial_store_credit_charges_remainder_only(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        app(WalletService::class)->credit($buyer, 50000, WalletTransactionType::Credit, null, 'Saldo awal test');

        $res = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'qris', ['use_store_credit' => true]);
        $res->assertStatus(201)
            ->assertJsonPath('data.store_credit_used', 50000)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value)
            ->assertJsonPath('data.payment_method', 'qris');

        $total = (int) $res->json('data.total_amount');
        $remainder = $total - 50000;
        $res->assertJsonPath('data.payment.amount', $remainder);

        $this->assertSame(0, (int) $buyer->fresh()->store_credit_balance);
        $this->assertDatabaseHas('wallet_transactions', [
            'user_id' => $buyer->id,
            'type' => WalletTransactionType::Checkout->value,
            'amount' => -50000,
            'balance_after' => 0,
        ]);

        $orderNumber = $res->json('data.order_number');

        // Webhook settlement harus membayar sisa saja, bukan total penuh.
        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $orderNumber,
            'transaction_status' => 'settlement',
            'status_code' => '200',
            'gross_amount' => (string) $total,
            'signature_key' => '',
        ])->assertStatus(422)->assertJsonPath('error_code', 'AMOUNT_MISMATCH');

        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $orderNumber,
            'transaction_status' => 'settlement',
            'status_code' => '200',
            'gross_amount' => (string) $remainder,
            'signature_key' => '',
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);
    }

    public function test_checkout_fully_covered_by_store_credit_is_paid_without_gateway(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        app(WalletService::class)->credit($buyer, 10000000, WalletTransactionType::Credit, null, 'Saldo awal test');

        $res = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'qris', ['use_store_credit' => true]);
        $res->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::Paid->value)
            ->assertJsonPath('data.payment_method', 'store_credit')
            ->assertJsonPath('data.payment.gateway', 'store_credit')
            ->assertJsonPath('data.payment.status', 'paid')
            ->assertJsonPath('data.payment.amount', 0);
        $this->assertNotNull($res->json('data.paid_at'));
        $this->assertNull($res->json('data.expires_at'));

        $total = (int) $res->json('data.total_amount');
        $res->assertJsonPath('data.store_credit_used', $total);
        $this->assertSame(10000000 - $total, (int) $buyer->fresh()->store_credit_balance);

        // Refund order saldo penuh kembali seluruhnya ke saldo toko.
        $orderId = (int) $res->json('data.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_method', 'store_credit');

        $this->assertSame(10000000, (int) $buyer->fresh()->store_credit_balance);
    }

    public function test_store_credit_returns_when_order_expires(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        app(WalletService::class)->credit($buyer, 50000, WalletTransactionType::Credit, null, 'Saldo awal test');

        $orderId = (int) $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'qris', ['use_store_credit' => true])
            ->assertStatus(201)->json('data.id');
        $this->assertSame(0, (int) $buyer->fresh()->store_credit_balance);

        $this->travel(16)->minutes();
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->travelBack();

        $this->assertSame(50000, (int) $buyer->fresh()->store_credit_balance);

        // Release ulang tidak mengembalikan saldo dua kali.
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->assertSame(50000, (int) $buyer->fresh()->store_credit_balance);
    }

    public function test_store_credit_never_goes_negative_across_two_checkouts(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variantA = $this->createRegularVariant(price: 200000);
        $variantB = $this->createRegularVariant(price: 200000);

        app(WalletService::class)->credit($buyer, 60000, WalletTransactionType::Credit, null, 'Saldo awal test');

        $first = $this->checkoutRegularRaw($buyer, $address->id, $variantA->id, 'qris', ['use_store_credit' => true]);
        $first->assertStatus(201)->assertJsonPath('data.store_credit_used', 60000);
        $this->assertSame(0, (int) $buyer->fresh()->store_credit_balance);

        // Checkout kedua hanya bisa memakai sisa saldo (0), bukan minus.
        $second = $this->checkoutRegularRaw($buyer, $address->id, $variantB->id, 'qris', ['use_store_credit' => true]);
        $second->assertStatus(201)->assertJsonPath('data.store_credit_used', 0);
        $second->assertJsonPath('data.payment.amount', (int) $second->json('data.total_amount'));
        $this->assertSame(0, (int) $buyer->fresh()->store_credit_balance);

        // Debit langsung melebihi saldo ditolak dan saldo tidak berubah.
        try {
            app(WalletService::class)->debit($buyer, 1000, WalletTransactionType::Debit);
            $this->fail('Debit melebihi saldo seharusnya ditolak.');
        } catch (ApiException $e) {
            $this->assertSame('INSUFFICIENT_STORE_CREDIT', $e->errorCode);
        }
        $this->assertSame(0, (int) $buyer->fresh()->store_credit_balance);
    }

    public function test_refund_webhook_is_idempotent(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'qris');
        app(PaymentService::class)->markAsPaid($orderId);
        $order = Order::query()->findOrFail($orderId);
        $this->assertSame(49, $variant->fresh()->stock_regular);

        $payload = [
            'order_id' => $order->order_number,
            'transaction_status' => 'refund',
            'status_code' => '200',
            'gross_amount' => (string) $order->total_amount,
            'refund_key' => 'refund-'.$order->order_number,
            'signature_key' => '',
        ];

        $this->postJson('/api/v1/webhooks/midtrans', $payload)
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Cancelled->value);
        $this->assertSame(50, $variant->fresh()->stock_regular);
        $this->assertSame(RefundStatus::Completed, $order->fresh()->refund_status);

        // Replay webhook yang sama: tidak ada efek ganda.
        $this->postJson('/api/v1/webhooks/midtrans', $payload)->assertStatus(200);
        $this->assertSame(50, $variant->fresh()->stock_regular);
        $this->assertDatabaseCount('audit_logs', 1);
    }

    public function test_refund_authorization_boundaries(): void
    {
        $buyer = User::factory()->create();
        $otherBuyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutRegular($buyer, $address->id, $variant->id, 'cod');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        // Pembeli lain tidak bisa mengisi data refund order orang lain.
        $this->actingAs($otherBuyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'bca',
            'account_number' => '1234567890',
            'account_name' => 'Penyusup',
        ])->assertStatus(404);

        $this->actingAs($otherBuyer)->postJson("/api/v1/orders/{$orderNumber}/refund-choice", [
            'choice' => 'store_credit',
        ])->assertStatus(404);

        // Non-admin tidak bisa memproses refund.
        $this->actingAs($buyer)->postJson("/api/v1/admin/orders/{$orderId}/refund")
            ->assertStatus(403);
    }

    public function test_guest_cannot_access_wallet(): void
    {
        $this->getJson('/api/v1/wallet')->assertStatus(401);
    }

    public function test_wallet_endpoint_returns_balance_and_paginated_history(): void
    {
        $buyer = User::factory()->create();

        app(WalletService::class)->credit($buyer, 30000, WalletTransactionType::Credit, null, 'Kompensasi 1');
        app(WalletService::class)->credit($buyer, 20000, WalletTransactionType::Credit, null, 'Kompensasi 2');

        $res = $this->actingAs($buyer)->getJson('/api/v1/wallet');
        $res->assertStatus(200)
            ->assertJsonPath('data.store_credit_balance', 50000)
            ->assertJsonPath('meta.pagination.total', 2);

        $transactions = $res->json('data.transactions.data');
        $this->assertCount(2, $transactions);
        $this->assertSame(20000, $transactions[0]['amount']);
        $this->assertSame(50000, $transactions[0]['balance_after']);
        $this->assertSame('credit', $transactions[0]['type']);
    }

    // -----------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------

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

    private function createRegularVariant(int $price)
    {
        $product = Product::create([
            'name' => 'Produk Refund '.uniqid(),
            'slug' => 'produk-refund-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'RFD-'.uniqid(),
            'name' => 'Size L',
            'price' => $price,
            'weight_gram' => 600,
            'stock_regular' => 50,
            'is_active' => true,
        ]);
    }

    private function checkoutRegularRaw(User $buyer, int $addressId, int $variantId, string $method, array $extra = [])
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variantId, 'qty' => 1,
        ])->assertStatus(201);

        return $this->actingAs($buyer)->postJson('/api/v1/checkout', array_merge([
            'address_id' => $addressId,
            'payment_method' => $method,
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ], $extra));
    }

    private function checkoutRegular(User $buyer, int $addressId, int $variantId, string $method, array $extra = []): int
    {
        return (int) $this->checkoutRegularRaw($buyer, $addressId, $variantId, $method, $extra)
            ->assertStatus(201)
            ->json('data.id');
    }
}
