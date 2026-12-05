<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\RefundStatus;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Jobs\ExpireUnpaidOrderJob;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Notifications\AdminManualProofUploaded;
use App\Notifications\BuyerManualProofRejected;
use App\Notifications\BuyerOrderPaid;
use App\Services\OrderExpirationService;
use App\Services\StoreSettingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ManualTransferPaymentTest extends TestCase
{
    use RefreshDatabase;

    public function test_manual_checkout_creates_pending_payment_without_gateway_charge(): void
    {
        Queue::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $res = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer');

        $res->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value)
            ->assertJsonPath('data.payment_method', 'manual_transfer')
            ->assertJsonPath('data.payment.gateway', 'manual_transfer')
            ->assertJsonPath('data.payment.payment_type', 'manual_transfer')
            ->assertJsonPath('data.payment.status', 'pending')
            ->assertJsonPath('data.manual_proof_status', 'none')
            ->assertJsonPath('data.manual_proof_url', null);

        $orderNumber = $res->json('data.order_number');
        $res->assertJsonPath('data.payment.external_id', 'MANUAL-'.$orderNumber);
        $this->assertNull($res->json('data.payment.qris_string'));
        $this->assertNull($res->json('data.payment.va_number'));

        // Service fee transfer manual = 0.
        $this->assertSame(0, (int) $res->json('data.service_fee'));

        $order = Order::query()->findOrFail($res->json('data.id'));
        $this->assertEqualsWithDelta(now()->addMinutes(1440)->timestamp, $order->expires_at->timestamp, 5);

        Queue::assertPushed(ExpireUnpaidOrderJob::class, function (ExpireUnpaidOrderJob $job) use ($order): bool {
            return $job->orderId === $order->id && $job->delay !== null;
        });
    }

    public function test_disabled_payment_methods_are_rejected_and_reflected_in_public_endpoint(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        // Endpoint publik: default semua aktif, rekening kosong.
        $this->getJson('/api/v1/payment-methods')
            ->assertStatus(200)
            ->assertJsonPath('data.methods.qris', true)
            ->assertJsonPath('data.methods.va', true)
            ->assertJsonPath('data.methods.manual_transfer', true)
            ->assertJsonPath('data.methods.cod', true)
            ->assertJsonPath('data.manual_bank.bank_name', '')
            ->assertJsonPath('data.manual_bank.account_number', '')
            ->assertJsonPath('data.manual_bank.account_holder', '');

        app(StoreSettingService::class)->updateMany([
            'payment_manual_transfer_enabled' => false,
            'payment_qris_enabled' => false,
            'manual_bank_name' => 'BCA',
            'manual_bank_account_number' => '1234567890',
            'manual_bank_account_holder' => 'WarDrop Store',
        ]);

        $this->getJson('/api/v1/payment-methods')
            ->assertStatus(200)
            ->assertJsonPath('data.methods.manual_transfer', false)
            ->assertJsonPath('data.methods.qris', false)
            ->assertJsonPath('data.methods.va', true)
            ->assertJsonPath('data.manual_bank.bank_name', 'BCA')
            ->assertJsonPath('data.manual_bank.account_number', '1234567890')
            ->assertJsonPath('data.manual_bank.account_holder', 'WarDrop Store');

        $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PAYMENT_METHOD_DISABLED');

        $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'qris')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PAYMENT_METHOD_DISABLED');
    }

    public function test_buyer_can_upload_proof_and_guards_are_enforced(): void
    {
        Storage::fake('public');
        Notification::fake();

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $otherBuyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.order_number');

        // User lain tidak bisa mengunggah bukti order orang lain.
        $this->actingAs($otherBuyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(404);

        // File bukan gambar ditolak validasi.
        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->create('dokumen.pdf', 100, 'application/pdf'),
        ])->assertStatus(422);

        // Pemilik berhasil: status pending, file tersimpan, admin dinotifikasi.
        $res = $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg', 600, 400),
        ]);

        $res->assertStatus(200)
            ->assertJsonPath('data.manual_proof_status', 'pending')
            ->assertJsonPath('data.manual_proof_rejection_reason', null);
        $this->assertNotNull($res->json('data.manual_proof_uploaded_at'));
        $this->assertNotNull($res->json('data.manual_proof_url'));

        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();
        $this->assertStringStartsWith('payment-proofs/', (string) $order->manual_proof_path);
        Storage::disk('public')->assertExists($order->manual_proof_path);
        $this->assertDatabaseHas('audit_logs', ['action' => 'order.manual_proof_uploaded']);
        Notification::assertSentTo($admin, AdminManualProofUploaded::class);

        // Order non-manual tidak boleh diunggahi bukti.
        $qrisNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'qris')
            ->assertStatus(201)->json('data.order_number');

        $this->actingAs($buyer)->post("/api/v1/orders/{$qrisNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(422)->assertJsonPath('error_code', 'MANUAL_PROOF_NOT_ALLOWED');
    }

    public function test_admin_confirm_marks_paid_and_requires_proof(): void
    {
        Storage::fake('public');
        Notification::fake();

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = (int) $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.id');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        // Belum ada bukti: konfirmasi ditolak berkode.
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/confirm-manual-payment")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'MANUAL_PROOF_REQUIRED');

        // Pembeli tidak bisa mengakses endpoint admin.
        $this->actingAs($buyer)->postJson("/api/v1/admin/orders/{$orderId}/confirm-manual-payment")
            ->assertStatus(403);

        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/confirm-manual-payment")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value)
            ->assertJsonPath('data.manual_proof_status', 'verified')
            ->assertJsonPath('data.payment.status', 'paid');

        $order = Order::query()->findOrFail($orderId);
        $this->assertNotNull($order->paid_at);
        $this->assertDatabaseHas('audit_logs', ['action' => 'order.manual_payment_confirmed']);
        Notification::assertSentTo($buyer, BuyerOrderPaid::class);
    }

    public function test_admin_reject_proof_keeps_order_pending_and_buyer_can_reupload(): void
    {
        Storage::fake('public');
        Notification::fake();

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = (int) $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.id');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(200);
        $firstPath = Order::query()->findOrFail($orderId)->manual_proof_path;

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/reject-manual-proof", [
            'reason' => 'Nominal tidak sesuai total pesanan',
        ])->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value)
            ->assertJsonPath('data.manual_proof_status', 'rejected')
            ->assertJsonPath('data.manual_proof_rejection_reason', 'Nominal tidak sesuai total pesanan');

        $this->assertDatabaseHas('audit_logs', ['action' => 'order.manual_proof_rejected']);
        Notification::assertSentTo($buyer, BuyerManualProofRejected::class);

        // Unggah ulang setelah ditolak: status kembali pending dan
        // file lama terhapus.
        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti-baru.jpg'),
        ])->assertStatus(200)
            ->assertJsonPath('data.manual_proof_status', 'pending')
            ->assertJsonPath('data.manual_proof_rejection_reason', null);

        $order = Order::query()->findOrFail($orderId);
        Storage::disk('public')->assertExists($order->manual_proof_path);
        Storage::disk('public')->assertMissing($firstPath);
    }

    public function test_manual_order_expires_and_stock_is_restored(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = (int) $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.id');
        $this->assertSame(49, $variant->fresh()->stock_regular);

        $this->travel(1441)->minutes();
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->travelBack();

        $this->assertSame(OrderStatus::Expired, Order::query()->findOrFail($orderId)->status);
        $this->assertSame(50, $variant->fresh()->stock_regular);
    }

    public function test_simulate_pay_is_rejected_for_manual_transfer(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.order_number');

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'MANUAL_PAYMENT_CONFIRMATION_REQUIRED');

        $this->assertSame(
            OrderStatus::PendingPayment,
            Order::query()->where('order_number', $orderNumber)->firstOrFail()->status,
        );
    }

    public function test_approval_manual_order_uses_120_minute_timer_then_proof_confirm_pays(): void
    {
        Storage::fake('public');
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $orderId = (int) $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'manual_transfer',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingApproval->value)
            ->json('data.id');

        $approveRes = $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve");
        $approveRes->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::PendingPayment->value);

        $order = Order::query()->with('payment')->findOrFail($orderId);
        $this->assertEqualsWithDelta(now()->addMinutes(120)->timestamp, $order->expires_at->timestamp, 5);
        $this->assertSame('MANUAL-'.$order->order_number, $order->payment->external_id);
        $this->assertNull($order->payment->qris_string);
        $this->assertNull($order->payment->va_number);
        $this->assertSame(0, $warItem->fresh()->remaining_stock);

        $this->actingAs($buyer)->post("/api/v1/orders/{$order->order_number}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/confirm-manual-payment")
            ->assertStatus(200)
            ->assertJsonPath('data.status', OrderStatus::Paid->value);
    }

    public function test_approval_manual_order_uses_event_timeout_when_customized(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario(eventTimeout: 45);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $orderId = (int) $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'manual_transfer',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ])->assertStatus(201)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        $order = Order::query()->findOrFail($orderId);
        $this->assertEqualsWithDelta(now()->addMinutes(45)->timestamp, $order->expires_at->timestamp, 5);
    }

    public function test_paid_manual_order_refund_to_store_credit_credits_wallet(): void
    {
        Storage::fake('public');

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutAndConfirmManual($buyer, $admin, $address->id, $variant->id);
        $order = Order::query()->findOrFail($orderId);
        $this->assertSame(OrderStatus::Paid, $order->status);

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
    }

    public function test_paid_manual_order_refund_via_bank_account_is_accepted(): void
    {
        Storage::fake('public');

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderId = $this->checkoutAndConfirmManual($buyer, $admin, $address->id, $variant->id);
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-choice", [
            'choice' => 'manual_transfer',
        ])->assertStatus(200);

        // Rekening tujuan diterima untuk order transfer manual.
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'bca',
            'account_number' => '1234567890',
            'account_name' => 'Budi Santoso',
        ])->assertStatus(200)
            ->assertJsonPath('data.refund_account_number_masked', '****7890');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/refund", [
            'refund_reference' => 'TRX-REFUND-MANUAL-1',
        ])->assertStatus(200)
            ->assertJsonPath('data.refund_status', RefundStatus::Completed->value)
            ->assertJsonPath('data.refund_method', 'manual_transfer')
            ->assertJsonPath('data.refund_reference', 'TRX-REFUND-MANUAL-1');
    }

    // -----------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------

    private function checkoutAndConfirmManual(User $buyer, User $admin, int $addressId, int $variantId): int
    {
        $orderId = (int) $this->checkoutRegularRaw($buyer, $addressId, $variantId, 'manual_transfer')
            ->assertStatus(201)->json('data.id');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg'),
        ])->assertStatus(200);

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/confirm-manual-payment")
            ->assertStatus(200);

        return $orderId;
    }

    private function makeApprovalScenario(int $eventTimeout = 15): array
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Approval Manual Limited',
            'slug' => 'approval-manual-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'AM-'.uniqid(),
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Approval Manual Flash',
            'slug' => 'approval-manual-flash-'.uniqid(),
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'checkout_mode' => WarCheckoutMode::Approval,
            'payment_timeout_minutes' => $eventTimeout,
            'status' => WarEventStatus::Active,
        ]);

        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 250000,
            'allocated_stock' => 1,
            'remaining_stock' => 1,
            'max_qty_per_user' => 1,
        ]);

        return [$buyer, $address, $variant, $warItem, $warEvent];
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

    private function createRegularVariant(int $price)
    {
        $product = Product::create([
            'name' => 'Produk Manual '.uniqid(),
            'slug' => 'produk-manual-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'MNL-'.uniqid(),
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
}
