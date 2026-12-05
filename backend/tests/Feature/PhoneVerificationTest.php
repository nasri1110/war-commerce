<?php

namespace Tests\Feature;

use App\Enums\OtpType;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Mail\OtpMail;
use App\Models\OtpCode;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\PhoneOtp\PhoneOtpSender;
use App\Services\StoreSettingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class PhoneVerificationTest extends TestCase
{
    use RefreshDatabase;

    /** @var object{sent: array<int, array{phone: string, code: string}>} */
    private object $fakeSender;

    protected function setUp(): void
    {
        parent::setUp();

        $this->fakeSender = new class implements PhoneOtpSender
        {
            /** @var array<int, array{phone: string, code: string}> */
            public array $sent = [];

            public function send(string $phone, string $code, int $expiresMinutes): void
            {
                $this->sent[] = ['phone' => $phone, 'code' => $code];
            }
        };
        $this->app->instance(PhoneOtpSender::class, $this->fakeSender);
    }

    public function test_send_and_verify_fills_phone_verified_at(): void
    {
        $user = User::factory()->create(['phone_verified_at' => null]);

        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')
            ->assertStatus(200)
            ->assertJsonPath('data.phone', $user->phone);

        $this->assertCount(1, $this->fakeSender->sent);
        $this->assertSame($user->phone, $this->fakeSender->sent[0]['phone']);
        $code = $this->fakeSender->sent[0]['code'];
        $this->assertMatchesRegularExpression('/^\d{6}$/', $code);
        $this->assertDatabaseHas('otp_codes', [
            'user_id' => $user->id,
            'phone' => $user->phone,
            'type' => OtpType::PhoneVerification->value,
        ]);

        $this->actingAs($user)->postJson('/api/v1/phone/verify-otp', ['code' => $code])
            ->assertStatus(200)
            ->assertJsonPath('data.phone_verified', true);

        $this->assertNotNull($user->fresh()->phone_verified_at);

        // /me mengekspos status verifikasi untuk frontend
        $this->actingAs($user)->getJson('/api/v1/me')
            ->assertStatus(200)
            ->assertJsonPath('data.user.phone_verified', true);
    }

    public function test_send_requires_registered_phone(): void
    {
        $user = User::factory()->create(['phone' => null, 'phone_verified_at' => null]);

        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PHONE_REQUIRED');

        $this->assertCount(0, $this->fakeSender->sent);
    }

    public function test_send_and_verify_rejected_when_already_verified(): void
    {
        $user = User::factory()->create(); // factory: phone_verified_at terisi

        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PHONE_ALREADY_VERIFIED');

        $this->actingAs($user)->postJson('/api/v1/phone/verify-otp', ['code' => '123456'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PHONE_ALREADY_VERIFIED');
    }

    public function test_wrong_code_rejected_and_attempts_increment(): void
    {
        $user = User::factory()->create(['phone_verified_at' => null]);
        $this->makePhoneOtp($user, '123456');

        $this->actingAs($user)->postJson('/api/v1/phone/verify-otp', ['code' => '000000'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'OTP_MISMATCH');

        $this->assertSame(1, OtpCode::query()->where('user_id', $user->id)->firstOrFail()->attempts);
        $this->assertNull($user->fresh()->phone_verified_at);
    }

    public function test_expired_code_rejected(): void
    {
        $user = User::factory()->create(['phone_verified_at' => null]);
        $this->makePhoneOtp($user, '123456', expiresAt: now()->subMinute());

        $this->actingAs($user)->postJson('/api/v1/phone/verify-otp', ['code' => '123456'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'OTP_EXPIRED');

        $this->assertNull($user->fresh()->phone_verified_at);
    }

    public function test_max_attempts_blocks_even_correct_code(): void
    {
        $user = User::factory()->create(['phone_verified_at' => null]);
        $this->makePhoneOtp($user, '123456', attempts: 5);

        $this->actingAs($user)->postJson('/api/v1/phone/verify-otp', ['code' => '123456'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'OTP_MAX_ATTEMPTS');

        $this->assertNull($user->fresh()->phone_verified_at);
    }

    public function test_send_cooldown_enforced(): void
    {
        $user = User::factory()->create(['phone_verified_at' => null]);

        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')->assertStatus(200);
        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')
            ->assertStatus(429)
            ->assertJsonPath('error_code', 'OTP_COOLDOWN');

        $this->assertCount(1, $this->fakeSender->sent);
    }

    public function test_endpoints_require_authentication(): void
    {
        $this->postJson('/api/v1/phone/send-otp')->assertStatus(401);
        $this->postJson('/api/v1/phone/verify-otp', ['code' => '123456'])->assertStatus(401);
    }

    public function test_http_driver_posts_code_with_bearer_token(): void
    {
        config([
            'wardrop.phone_otp.driver' => 'http',
            'wardrop.phone_otp.http_url' => 'https://gateway.example.test/send-otp',
            'wardrop.phone_otp.http_token' => 'test-token',
        ]);
        // Lepas fake agar binding AppServiceProvider (driver http) yang dipakai
        $this->app->forgetInstance(PhoneOtpSender::class);
        Http::fake(['*' => Http::response(['ok' => true], 200)]);

        $user = User::factory()->create(['phone_verified_at' => null]);
        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')->assertStatus(200);

        Http::assertSent(function (HttpRequest $request) use ($user): bool {
            return $request->url() === 'https://gateway.example.test/send-otp'
                && $request->hasHeader('Authorization', 'Bearer test-token')
                && $request['phone'] === $user->phone
                && preg_match('/^\d{6}$/', (string) $request['code']) === 1;
        });
    }

    public function test_log_driver_is_default_and_makes_no_http_call(): void
    {
        $this->app->forgetInstance(PhoneOtpSender::class);
        Http::fake();
        Http::preventStrayRequests();

        $user = User::factory()->create(['phone_verified_at' => null]);
        $this->actingAs($user)->postJson('/api/v1/phone/send-otp')->assertStatus(200);

        Http::assertNothingSent();
        $this->assertDatabaseHas('otp_codes', [
            'user_id' => $user->id,
            'type' => OtpType::PhoneVerification->value,
        ]);
    }

    public function test_changing_phone_in_profile_resets_verification(): void
    {
        $user = User::factory()->create(); // terverifikasi
        $oldPhone = $user->phone;

        // Simpan profil tanpa ganti nomor: status verifikasi dipertahankan
        $this->actingAs($user)->putJson('/api/v1/me', [
            'name' => $user->name,
            'phone' => $oldPhone,
        ])->assertStatus(200);
        $this->assertNotNull($user->fresh()->phone_verified_at);

        // Ganti nomor: verifikasi gugur
        $this->actingAs($user)->putJson('/api/v1/me', [
            'name' => $user->name,
            'phone' => '081298765432',
        ])->assertStatus(200);
        $fresh = $user->fresh();
        $this->assertSame('6281298765432', $fresh->phone);
        $this->assertNull($fresh->phone_verified_at);
    }

    public function test_register_otp_verification_does_not_verify_phone(): void
    {
        Mail::fake();

        $this->postJson('/api/v1/auth/register', [
            'name' => 'Sari Dewi',
            'email' => 'sari@example.com',
            'phone' => '081234567890',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(201);

        $sentCode = null;
        Mail::assertQueued(OtpMail::class, function (OtpMail $mail) use (&$sentCode): bool {
            $sentCode = $mail->code;

            return $mail->hasTo('sari@example.com');
        });

        $this->postJson('/api/v1/auth/verify-otp', [
            'email' => 'sari@example.com',
            'code' => $sentCode,
        ])->assertStatus(200);

        $user = User::query()->where('email', 'sari@example.com')->firstOrFail();
        $this->assertNotNull($user->email_verified_at);
        // OTP email tidak membuktikan kepemilikan nomor HP
        $this->assertNull($user->phone_verified_at);
    }

    public function test_gate_blocks_unverified_war_direct_checkout(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario(WarCheckoutMode::Direct, phoneVerified: false);
        $this->enableGate();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PHONE_NOT_VERIFIED');

        // Ditolak sebelum reserve: stok utuh, tidak ada order
        $this->assertSame(1, $warItem->fresh()->remaining_stock);
        $this->assertSame(0, Order::query()->count());
    }

    public function test_gate_allows_verified_war_direct_checkout(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario(WarCheckoutMode::Direct, phoneVerified: true);
        $this->enableGate();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(201);

        $this->assertSame(0, $warItem->fresh()->remaining_stock);
    }

    public function test_gate_blocks_unverified_war_approval_checkout(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario(WarCheckoutMode::Approval, phoneVerified: false);
        $this->enableGate();

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PHONE_NOT_VERIFIED');

        $this->assertSame(0, Order::query()->count());
    }

    public function test_gate_disabled_by_default_allows_unverified_war_checkout(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario(WarCheckoutMode::Direct, phoneVerified: false);
        // Tanpa mengaktifkan setting: default nonaktif

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(201);
    }

    public function test_gate_does_not_block_regular_checkout(): void
    {
        $buyer = User::factory()->create(['phone_verified_at' => null]);
        $address = $this->createAddress($buyer);
        $this->enableGate();

        $product = Product::create([
            'name' => 'Kaos Reguler',
            'slug' => 'kaos-reguler-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'KR-'.uniqid(),
            'name' => 'L',
            'price' => 150000,
            'weight_gram' => 300,
            'stock_regular' => 5,
            'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(201);
    }

    public function test_owner_can_toggle_gate_setting_via_api(): void
    {
        $owner = User::factory()->create(['role' => UserRole::Owner]);

        $this->actingAs($owner)->getJson('/api/v1/owner/settings')
            ->assertStatus(200)
            ->assertJsonPath('data.require_phone_verification_for_war', false);

        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'require_phone_verification_for_war' => true,
        ])->assertStatus(200)
            ->assertJsonPath('data.require_phone_verification_for_war', true);
    }

    private function makePhoneOtp(User $user, string $plainCode, ?\DateTimeInterface $expiresAt = null, int $attempts = 0): OtpCode
    {
        return OtpCode::create([
            'user_id' => $user->id,
            'email' => $user->email,
            'phone' => $user->phone,
            'type' => OtpType::PhoneVerification,
            'code_hash' => Hash::make($plainCode),
            'attempts' => $attempts,
            'expires_at' => $expiresAt ?? now()->addMinutes(10),
        ]);
    }

    private function enableGate(): void
    {
        app(StoreSettingService::class)->updateMany([
            'require_phone_verification_for_war' => true,
        ]);
    }

    private function makeWarScenario(WarCheckoutMode $mode, bool $phoneVerified): array
    {
        $buyer = User::factory()->create([
            'phone_verified_at' => $phoneVerified ? now() : null,
        ]);
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Phone Gate Drop',
            'slug' => 'phone-gate-drop-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'PG-'.uniqid(),
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Phone Gate Flash',
            'slug' => 'phone-gate-flash-'.uniqid(),
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'checkout_mode' => $mode,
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

        return [$buyer, $address, $variant, $warItem, $warEvent];
    }

    private function checkoutPayload($address): array
    {
        return [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ];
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
