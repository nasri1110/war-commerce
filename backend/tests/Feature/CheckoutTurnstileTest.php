<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CheckoutTurnstileTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-turnstile-secret';

    public function test_checkout_without_turnstile_secret_works_normally(): void
    {
        // Secret kosong (default) = fitur nonaktif: checkout tanpa token lolos.
        config(['wardrop.turnstile.secret_key' => '']);
        Http::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(201);

        Http::assertNothingSent();
    }

    public function test_checkout_with_secret_and_valid_token_succeeds(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake([
            'challenges.cloudflare.com/*' => Http::response(['success' => true], 200),
        ]);

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'valid-token'))
            ->assertStatus(201);

        Http::assertSent(fn (HttpRequest $request): bool => $request->url() === 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
            && $request['secret'] === self::SECRET
            && $request['response'] === 'valid-token');
    }

    public function test_checkout_with_secret_and_invalid_token_is_rejected(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake([
            'challenges.cloudflare.com/*' => Http::response([
                'success' => false,
                'error-codes' => ['invalid-input-response'],
            ], 200),
        ]);

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'bad-token'))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CAPTCHA_FAILED');

        $this->assertSame(0, Order::query()->count());
    }

    public function test_checkout_with_secret_and_missing_token_is_rejected(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CAPTCHA_FAILED');

        // Token kosong ditolak lokal tanpa memanggil siteverify.
        Http::assertNothingSent();
        $this->assertSame(0, Order::query()->count());
    }

    public function test_checkout_fails_closed_when_siteverify_unreachable(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake(fn () => throw new ConnectionException('cURL error 28: timeout'));

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'some-token'))
            ->assertStatus(503)
            ->assertJsonPath('error_code', 'CAPTCHA_UNAVAILABLE');

        $this->assertSame(0, Order::query()->count());
    }

    public function test_checkout_fails_closed_when_siteverify_returns_server_error(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake([
            'challenges.cloudflare.com/*' => Http::response('Bad Gateway', 502),
        ]);

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario();
        $this->addToCart($buyer, $variant, $warItem);

        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'some-token'))
            ->assertStatus(503)
            ->assertJsonPath('error_code', 'CAPTCHA_UNAVAILABLE');

        $this->assertSame(0, Order::query()->count());
    }

    public function test_approval_mode_checkout_also_requires_turnstile(): void
    {
        config(['wardrop.turnstile.secret_key' => self::SECRET]);
        Http::fake([
            'challenges.cloudflare.com/*' => Http::sequence()
                ->push(['success' => false, 'error-codes' => ['timeout-or-duplicate']], 200)
                ->push(['success' => true], 200),
        ]);

        [$buyer, $address, $variant, $warItem] = $this->makeWarScenario(approval: true);
        $this->addToCart($buyer, $variant, $warItem);

        // Token tidak valid: tidak masuk antrean.
        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'stale-token'))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CAPTCHA_FAILED');
        $this->assertSame(0, Order::query()->count());

        // Token valid: masuk antrean persetujuan seperti biasa.
        $this->actingAs($buyer)->postJson('/api/v1/checkout', $this->checkoutPayload($address, 'fresh-token'))
            ->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingApproval->value);
    }

    public function test_checkout_ip_rate_limit_blocks_after_limit(): void
    {
        config(['wardrop.checkout_ip_per_minute' => 3]);

        $buyer = User::factory()->create();

        // Payload sengaja tidak lengkap (422 validasi) — throttle tetap
        // menghitung percobaan. Tiga pertama lolos limiter, keempat 429.
        for ($i = 0; $i < 3; $i++) {
            $this->actingAs($buyer)->postJson('/api/v1/checkout', [])
                ->assertStatus(422);
        }

        $this->actingAs($buyer)->postJson('/api/v1/checkout', [])
            ->assertStatus(429);
    }

    public function test_checkout_ip_rate_limit_can_be_disabled_via_config(): void
    {
        config(['wardrop.checkout_ip_per_minute' => 0]);

        $buyer = User::factory()->create();

        // Lapis IP mati: percobaan beruntun tidak kena 429 dari lapis IP
        // (lapis per-user 20/menit tetap berlaku, belum tercapai di sini).
        for ($i = 0; $i < 5; $i++) {
            $this->actingAs($buyer)->postJson('/api/v1/checkout', [])
                ->assertStatus(422);
        }
    }

    private function checkoutPayload($address, ?string $turnstileToken = null): array
    {
        $payload = [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ];

        if ($turnstileToken !== null) {
            $payload['turnstile_token'] = $turnstileToken;
        }

        return $payload;
    }

    private function addToCart(User $buyer, $variant, $warItem): void
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);
    }

    private function makeWarScenario(bool $approval = false): array
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Turnstile Limited',
            'slug' => 'turnstile-limited-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'TS-'.uniqid(),
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Turnstile Flash Drop',
            'slug' => 'turnstile-flash-'.uniqid(),
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'checkout_mode' => $approval ? WarCheckoutMode::Approval : WarCheckoutMode::Direct,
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
