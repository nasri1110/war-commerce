<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\OtpCode;
use App\Models\Product;
use App\Models\User;
use App\Services\Payment\PaymentService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Regresi untuk audit keamanan 2026-12-06: kedaluwarsa token Sanctum,
 * fail-fast driver pembayaran mock di production, bukti transfer di
 * disk privat + kontrol akses endpoint-nya, anti-enumerasi resend OTP,
 * batasan image_url ulasan, dan IDOR lintas pengguna.
 */
class SecurityHardeningTest extends TestCase
{
    use RefreshDatabase;

    public function test_sanctum_tokens_have_expiry_configured(): void
    {
        $expiration = config('sanctum.expiration');

        $this->assertNotNull($expiration, 'Token Sanctum tidak boleh berlaku selamanya.');
        $this->assertGreaterThan(0, (int) $expiration);
    }

    public function test_mock_payment_driver_fails_fast_in_production(): void
    {
        config(['wardrop.payment_driver' => 'mock']);
        $this->app['env'] = 'production';

        try {
            app(PaymentService::class)->gateway();
            $this->fail('gateway() seharusnya menolak driver mock di production.');
        } catch (ApiException $e) {
            $this->assertSame('PAYMENT_DRIVER_MISCONFIGURED', $e->errorCode);
            $this->assertSame(503, $e->status);
        }
    }

    public function test_midtrans_driver_is_accepted_in_production(): void
    {
        config(['wardrop.payment_driver' => 'midtrans']);
        $this->app['env'] = 'production';

        $gateway = app(PaymentService::class)->gateway();

        $this->assertInstanceOf(\App\Services\Payment\MidtransGateway::class, $gateway);
    }

    public function test_payment_proof_is_private_and_access_controlled(): void
    {
        Storage::fake('local');
        Notification::fake();
        Queue::fake();

        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $otherBuyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.order_number');

        $this->actingAs($buyer)->post("/api/v1/orders/{$orderNumber}/payment-proof", [
            'proof' => UploadedFile::fake()->image('bukti.jpg', 600, 400),
        ])->assertStatus(200);

        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();

        // File ada di disk privat, BUKAN di disk public.
        Storage::disk('local')->assertExists($order->manual_proof_path);
        Storage::disk('public')->assertMissing($order->manual_proof_path);

        // Pemilik bisa membuka buktinya lewat endpoint terautentikasi.
        $this->actingAs($buyer)
            ->get("/api/v1/orders/{$orderNumber}/payment-proof")
            ->assertStatus(200)
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        // Pengguna lain tidak bisa (404, keberadaan order tidak bocor).
        $this->actingAs($otherBuyer)
            ->get("/api/v1/orders/{$orderNumber}/payment-proof")
            ->assertStatus(404);

        // Tamu tidak bisa (guard dibersihkan agar request benar-benar anonim).
        $this->app['auth']->forgetGuards();
        $this->get("/api/v1/orders/{$orderNumber}/payment-proof")
            ->assertStatus(401);

        // Admin bisa lewat endpoint admin; pembeli biasa tidak.
        $this->actingAs($admin)
            ->get("/api/v1/admin/orders/{$order->id}/payment-proof")
            ->assertStatus(200);

        $this->actingAs($otherBuyer)
            ->get("/api/v1/admin/orders/{$order->id}/payment-proof")
            ->assertStatus(403);

        // manual_proof_url menunjuk endpoint API, bukan URL publik storage.
        $this->assertSame(
            "/api/v1/orders/{$orderNumber}/payment-proof",
            $order->fresh()->manual_proof_url,
        );
    }

    public function test_resend_otp_does_not_enumerate_accounts(): void
    {
        $verified = User::factory()->create(['email_verified_at' => now()]);
        $unverified = User::factory()->create(['email_verified_at' => null]);

        $unknown = $this->postJson('/api/v1/auth/resend-otp', [
            'email' => 'tidak-ada@example.test', 'type' => 'register',
        ])->assertStatus(200);

        $knownVerified = $this->postJson('/api/v1/auth/resend-otp', [
            'email' => $verified->email, 'type' => 'register',
        ])->assertStatus(200);

        // Pesan identik: tidak membocorkan email terdaftar/terverifikasi.
        $this->assertSame($unknown->json('message'), $knownVerified->json('message'));
        $this->assertDatabaseMissing('otp_codes', ['email' => $verified->email]);

        // Akun belum terverifikasi tetap menerima kode.
        $this->postJson('/api/v1/auth/resend-otp', [
            'email' => $unverified->email, 'type' => 'register',
        ])->assertStatus(200);

        $this->assertTrue(
            OtpCode::query()->where('email', $unverified->email)->exists(),
        );
    }

    public function test_cross_user_cannot_access_orders_addresses_or_refund_account(): void
    {
        Queue::fake();

        $buyer = User::factory()->create();
        $otherBuyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'manual_transfer')
            ->assertStatus(201)->json('data.order_number');

        // Detail order pengguna lain -> 404.
        $this->actingAs($otherBuyer)
            ->getJson("/api/v1/orders/{$orderNumber}")
            ->assertStatus(404);

        // Ubah/hapus alamat pengguna lain -> 404.
        $this->actingAs($otherBuyer)->putJson("/api/v1/addresses/{$address->id}", [
            'label' => 'Diubah orang lain',
            'recipient_name' => 'Penyusup',
            'phone' => '6281234567890',
            'province' => 'DKI Jakarta',
            'city' => 'Jakarta',
            'district' => 'Setiabudi',
            'postal_code' => '12910',
            'full_address' => 'Jl. Palsu No. 1',
        ])->assertStatus(404);

        $this->actingAs($otherBuyer)
            ->deleteJson("/api/v1/addresses/{$address->id}")
            ->assertStatus(404);

        // Isi rekening refund untuk order pengguna lain -> 404.
        $this->actingAs($otherBuyer)->postJson("/api/v1/orders/{$orderNumber}/refund-account", [
            'bank' => 'BCA',
            'account_number' => '1234567890',
            'account_name' => 'Penyusup',
        ])->assertStatus(404);
    }

    public function test_review_image_url_must_point_to_own_storage(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $orderNumber = $this->checkoutRegularRaw($buyer, $address->id, $variant->id, 'cod')
            ->assertStatus(201)->json('data.order_number');

        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();
        $order->update(['status' => 'shipped', 'shipped_at' => now()]);
        $itemId = $order->items()->firstOrFail()->id;

        // URL eksternal bebas ditolak.
        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $itemId,
            'rating' => 5,
            'body' => 'Bagus',
            'image_url' => 'https://evil.example.test/tracker.jpg',
        ])->assertStatus(422);

        // URL hasil upload sendiri diterima.
        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $itemId,
            'rating' => 5,
            'body' => 'Bagus',
            'image_url' => 'http://localhost/storage/reviews/foto-ulasan.jpg',
        ])->assertStatus(201);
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
            'name' => 'Produk Keamanan '.uniqid(),
            'slug' => 'produk-keamanan-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'SEC-'.uniqid(),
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
