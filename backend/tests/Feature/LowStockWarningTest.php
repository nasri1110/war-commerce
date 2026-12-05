<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Notifications\AdminLowStock;
use App\Services\OrderExpirationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class LowStockWarningTest extends TestCase
{
    use RefreshDatabase;

    public function test_checkout_crossing_default_threshold_notifies_admin_and_owner_once(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $variant = $this->makeVariant(6);

        // Stok 6 -> 5 (tepat di ambang default 5): satu notifikasi.
        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201);

        $this->assertSame(5, $variant->fresh()->stock_regular);
        $this->assertNotNull($variant->fresh()->low_stock_notified_at);

        Notification::assertSentTo($admin, AdminLowStock::class, function ($notification, $channels) use ($admin, $variant) {
            $data = $notification->toDatabase($admin);

            return $channels === ['database']
                && $data['event'] === 'admin_low_stock'
                && $data['title'] === 'Stok menipis'
                && $data['message'] === "Stok menipis: {$variant->product->name} — {$variant->name} tersisa 5."
                && $data['variant_id'] === $variant->id
                && $data['sku'] === $variant->sku
                && $data['stock'] === 5
                && $data['threshold'] === 5
                && $data['url'] === '/admin';
        });
        Notification::assertSentToTimes($admin, AdminLowStock::class, 1);
        Notification::assertSentToTimes($owner, AdminLowStock::class, 1);
        Notification::assertNotSentTo($buyer, AdminLowStock::class);
    }

    public function test_further_decreases_do_not_notify_again(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $variant = $this->makeVariant(7);

        $this->checkoutRegular($buyer, $address, $variant, 2)->assertStatus(201); // 7 -> 5
        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201); // 5 -> 4
        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201); // 4 -> 3

        $this->assertSame(3, $variant->fresh()->stock_regular);
        Notification::assertSentToTimes($admin, AdminLowStock::class, 1);
        Notification::assertSentToTimes($owner, AdminLowStock::class, 1);
    }

    public function test_checkout_staying_above_threshold_does_not_notify(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $variant = $this->makeVariant(20);

        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201);

        $this->assertSame(19, $variant->fresh()->stock_regular);
        $this->assertNull($variant->fresh()->low_stock_notified_at);
        Notification::assertNotSentTo($admin, AdminLowStock::class);
    }

    public function test_restock_via_product_update_resets_flag_and_next_decrease_notifies_again(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $variant = $this->makeVariant(6);

        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201); // 6 -> 5, notifikasi 1
        Notification::assertSentToTimes($admin, AdminLowStock::class, 1);
        $this->assertNotNull($variant->fresh()->low_stock_notified_at);

        // Restock lewat edit produk admin: stok 5 -> 20, penanda kosong.
        $this->actingAs($admin)->putJson("/api/v1/admin/products/{$variant->product_id}", [
            'variants' => [[
                'id' => $variant->id,
                'sku' => $variant->sku,
                'name' => $variant->name,
                'price' => $variant->price,
                'weight_gram' => $variant->weight_gram,
                'stock_regular' => 20,
            ]],
        ])->assertStatus(200);

        $this->assertSame(20, $variant->fresh()->stock_regular);
        $this->assertNull($variant->fresh()->low_stock_notified_at);

        // Penurunan berikutnya melewati ambang: notifikasi baru.
        $this->checkoutRegular($buyer, $address, $variant, 16)->assertStatus(201); // 20 -> 4
        Notification::assertSentToTimes($admin, AdminLowStock::class, 2);
        $this->assertNotNull($variant->fresh()->low_stock_notified_at);
    }

    public function test_stock_restored_by_order_release_resets_flag(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $variant = $this->makeVariant(6);

        $orderId = (int) $this->checkoutRegular($buyer, $address, $variant, 1)
            ->assertStatus(201)
            ->json('data.id');
        Notification::assertSentToTimes($admin, AdminLowStock::class, 1);

        // Order dibatalkan: stok kembali 5 -> 6 (di atas ambang).
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Cancelled);

        $this->assertSame(6, $variant->fresh()->stock_regular);
        $this->assertNull($variant->fresh()->low_stock_notified_at);

        // Checkout lagi melewati ambang: notifikasi baru.
        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201);
        Notification::assertSentToTimes($admin, AdminLowStock::class, 2);
    }

    public function test_custom_threshold_from_settings_is_respected(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $variant = $this->makeVariant(6);

        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 2,
        ])->assertStatus(200)->assertJsonPath('data.low_stock_threshold', 2);

        // 6 -> 5: di atas ambang custom 2, tidak ada notifikasi
        // (dengan ambang default 5 ini akan menotifikasi).
        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201);
        Notification::assertNotSentTo($admin, AdminLowStock::class);

        // 5 -> 2: mencapai ambang custom, notifikasi terkirim.
        $this->checkoutRegular($buyer, $address, $variant, 3)->assertStatus(201);
        Notification::assertSentToTimes($admin, AdminLowStock::class, 1);
        Notification::assertSentTo($admin, AdminLowStock::class, function ($notification) use ($admin) {
            $data = $notification->toDatabase($admin);

            return $data['stock'] === 2 && $data['threshold'] === 2;
        });
    }

    public function test_threshold_zero_disables_notifications(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $variant = $this->makeVariant(3);

        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 0,
        ])->assertStatus(200)->assertJsonPath('data.low_stock_threshold', 0);

        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201); // 3 -> 2
        $this->checkoutRegular($buyer, $address, $variant, 2)->assertStatus(201); // 2 -> 0

        $this->assertSame(0, $variant->fresh()->stock_regular);
        $this->assertNull($variant->fresh()->low_stock_notified_at);
        Notification::assertNotSentTo($admin, AdminLowStock::class);
        Notification::assertNotSentTo($owner, AdminLowStock::class);
    }

    public function test_low_stock_notification_is_stored_in_database_for_staff(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $variant = $this->makeVariant(6);

        $this->checkoutRegular($buyer, $address, $variant, 1)->assertStatus(201);

        $this->assertDatabaseHas('notifications', [
            'type' => AdminLowStock::class,
            'notifiable_type' => User::class,
            'notifiable_id' => $admin->id,
            'read_at' => null,
        ]);

        $row = $admin->notifications()->firstOrFail();
        $this->assertSame('admin_low_stock', $row->data['event']);
        $this->assertSame($variant->id, $row->data['variant_id']);
        $this->assertSame(5, $row->data['stock']);
        $this->assertSame(0, $buyer->notifications()->count());
    }

    public function test_low_stock_endpoint_lists_only_active_variants_at_or_below_threshold(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $buyer = User::factory()->create();

        $below = $this->makeVariant(3);
        $atThreshold = $this->makeVariant(5);
        $above = $this->makeVariant(6);
        $inactiveProduct = $this->makeVariant(1, productActive: false);
        $inactiveVariant = $this->makeVariant(1, variantActive: false);

        // Tamu tidak boleh (dicek sebelum actingAs agar sesi tidak terbawa).
        $this->getJson('/api/v1/admin/products/low-stock')->assertStatus(401);

        $response = $this->actingAs($admin)->getJson('/api/v1/admin/products/low-stock')
            ->assertStatus(200)
            ->assertJsonPath('meta.low_stock_threshold', 5)
            ->assertJsonPath('meta.pagination.total', 2);

        $ids = collect($response->json('data.data'))->pluck('id')->all();
        // Terurut stok tersedikit dulu.
        $this->assertSame([$below->id, $atThreshold->id], $ids);
        $this->assertNotContains($above->id, $ids);
        $this->assertNotContains($inactiveProduct->id, $ids);
        $this->assertNotContains($inactiveVariant->id, $ids);

        $first = $response->json('data.data.0');
        $this->assertSame($below->sku, $first['sku']);
        $this->assertSame(3, $first['stock_regular']);
        $this->assertSame($below->product->name, $first['product']['name']);

        // Owner boleh, pembeli tidak.
        $this->actingAs($owner)->getJson('/api/v1/admin/products/low-stock')->assertStatus(200);
        $this->actingAs($buyer)->getJson('/api/v1/admin/products/low-stock')->assertStatus(403);
    }

    public function test_low_stock_threshold_setting_default_and_validation(): void
    {
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        // Default 5.
        $this->actingAs($owner)->getJson('/api/v1/owner/settings')
            ->assertStatus(200)
            ->assertJsonPath('data.low_stock_threshold', 5);

        // Di luar rentang 0..1000 ditolak.
        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 1001,
        ])->assertStatus(422);
        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => -1,
        ])->assertStatus(422);
        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 'banyak',
        ])->assertStatus(422);

        // Batas atas diterima; admin tidak bisa mengubah pengaturan owner.
        $this->actingAs($owner)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 1000,
        ])->assertStatus(200)->assertJsonPath('data.low_stock_threshold', 1000);
        $this->actingAs($admin)->putJson('/api/v1/owner/settings', [
            'low_stock_threshold' => 3,
        ])->assertStatus(403);
    }

    private function makeVariant(int $stock, bool $productActive = true, bool $variantActive = true): ProductVariant
    {
        $product = Product::create([
            'name' => 'Produk Stok '.uniqid(),
            'slug' => 'produk-stok-'.uniqid(),
            'is_active' => $productActive,
        ]);

        return $product->variants()->create([
            'sku' => 'LS-'.strtoupper(uniqid()),
            'name' => 'Size L',
            'price' => 200000,
            'weight_gram' => 600,
            'stock_regular' => $stock,
            'is_active' => $variantActive,
        ]);
    }

    private function checkoutRegular(User $buyer, $address, ProductVariant $variant, int $qty)
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'qty' => $qty,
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
