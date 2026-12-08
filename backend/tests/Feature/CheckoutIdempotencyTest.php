<?php

namespace Tests\Feature;

use App\Models\IdempotencyKey;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\UserAddress;
use App\Services\CheckoutIdempotencyService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CheckoutIdempotencyTest extends TestCase
{
    use RefreshDatabase;

    public function test_retry_with_same_key_and_payload_replays_one_order(): void
    {
        [$buyer, $address, $variant] = $this->seedCheckout();
        $payload = $this->payload($address);

        $first = $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-123')
            ->postJson('/api/v1/checkout', $payload)
            ->assertCreated();

        $retry = $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-123')
            ->postJson('/api/v1/checkout', $payload)
            ->assertCreated()
            ->assertJsonPath('data.id', $first->json('data.id'));

        $this->assertSame($first->json('data.order_number'), $retry->json('data.order_number'));
        $this->assertSame(1, Order::query()->count());
        $this->assertSame(1, Payment::query()->count());
        $this->assertSame(9, $variant->fresh()->stock_regular);

        $record = IdempotencyKey::query()->sole();
        $this->assertSame(IdempotencyKey::STATUS_COMPLETED, $record->status);
        $this->assertSame(hash('sha256', 'checkout-key-123'), $record->key_hash);
        $this->assertSame((int) $first->json('data.id'), $record->order_id);
    }

    public function test_same_key_with_different_payload_is_rejected(): void
    {
        [$buyer, $address] = $this->seedCheckout();
        $payload = $this->payload($address);

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-456')
            ->postJson('/api/v1/checkout', $payload)
            ->assertCreated();

        $changed = $payload;
        $changed['notes'] = 'Titip di satpam';

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-456')
            ->postJson('/api/v1/checkout', $changed)
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'IDEMPOTENCY_KEY_REUSED');

        $this->assertSame(1, Order::query()->count());
    }

    public function test_fresh_processing_claim_blocks_a_concurrent_retry(): void
    {
        [$buyer, $address] = $this->seedCheckout();
        $this->createRecord($buyer, 'checkout-key-789', $address, IdempotencyKey::STATUS_PROCESSING);

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-789')
            ->postJson('/api/v1/checkout', $this->payload($address))
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'IDEMPOTENCY_IN_PROGRESS');

        $this->assertSame(0, Order::query()->count());
    }

    public function test_failed_claim_can_be_retried_with_same_key_and_payload(): void
    {
        [$buyer, $address] = $this->seedCheckout();
        $this->createRecord($buyer, 'checkout-key-failed', $address, IdempotencyKey::STATUS_FAILED);

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'checkout-key-failed')
            ->postJson('/api/v1/checkout', $this->payload($address))
            ->assertCreated();

        $this->assertSame(1, Order::query()->count());
        $this->assertSame(
            IdempotencyKey::STATUS_COMPLETED,
            IdempotencyKey::query()->sole()->status,
        );
    }

    public function test_invalid_idempotency_key_is_rejected(): void
    {
        [$buyer, $address] = $this->seedCheckout();

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'bad key!')
            ->postJson('/api/v1/checkout', $this->payload($address))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'INVALID_IDEMPOTENCY_KEY');

        $this->assertSame(0, Order::query()->count());
        $this->assertSame(0, IdempotencyKey::query()->count());
    }

    public function test_same_key_is_scoped_per_user(): void
    {
        [$buyer, $address] = $this->seedCheckout();
        [$otherBuyer, $otherAddress] = $this->seedCheckout('other-product');

        $this->actingAs($buyer)
            ->withHeader('Idempotency-Key', 'shared-key-123')
            ->postJson('/api/v1/checkout', $this->payload($address))
            ->assertCreated();

        $this->actingAs($otherBuyer)
            ->withHeader('Idempotency-Key', 'shared-key-123')
            ->postJson('/api/v1/checkout', $this->payload($otherAddress))
            ->assertCreated();

        $this->assertSame(2, Order::query()->count());
        $this->assertSame(2, IdempotencyKey::query()->count());
    }

    /**
     * @return array{User, UserAddress, ProductVariant}
     */
    private function seedCheckout(string $slug = 'idempotency-product'): array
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

        $product = Product::create([
            'name' => 'Idempotency Product '.$slug,
            'slug' => $slug,
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => strtoupper($slug),
            'name' => 'Default',
            'price' => 100000,
            'weight_gram' => 500,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => 1,
        ])->assertCreated();

        return [$buyer, $address, $variant];
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(UserAddress $address): array
    {
        return [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ];
    }

    private function createRecord(User $buyer, string $key, UserAddress $address, string $status): IdempotencyKey
    {
        return IdempotencyKey::create([
            'user_id' => $buyer->id,
            'scope' => CheckoutIdempotencyService::SCOPE,
            'key_hash' => hash('sha256', $key),
            'request_hash' => app(CheckoutIdempotencyService::class)->requestHash([
                'address_id' => $address->id,
                'payment_method' => 'qris',
                'bank_code' => null,
                'courier_code' => 'jne',
                'courier_service' => 'REG',
                'notes' => null,
                'cart_item_ids' => null,
                'coupon_code' => null,
                'use_store_credit' => false,
            ]),
            'claim_token' => (string) Str::uuid(),
            'status' => $status,
            'expires_at' => now()->addDay(),
        ]);
    }
}
