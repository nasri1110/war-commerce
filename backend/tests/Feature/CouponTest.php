<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Coupon;
use App\Models\CouponUsage;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\OrderExpirationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CouponTest extends TestCase
{
    use RefreshDatabase;

    // -----------------------------------------------------------------
    // Admin CRUD
    // -----------------------------------------------------------------

    public function test_admin_can_create_coupon_with_uppercase_code_and_duplicate_is_rejected(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $this->actingAs($buyer)->postJson('/api/v1/admin/coupons', [
            'code' => 'HEMAT10', 'type' => 'percent', 'value' => 10,
        ])->assertStatus(403);

        $res = $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'hemat10',
            'type' => 'percent',
            'value' => 10,
            'min_purchase' => 100000,
            'max_discount' => 20000,
            'quota' => 5,
            'per_user_limit' => 1,
            'applies_to' => 'all',
            'is_active' => true,
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('data.code', 'HEMAT10')
            ->assertJsonPath('data.type', 'percent')
            ->assertJsonPath('data.used_count', 0);

        // Duplikat (case-insensitive karena disimpan UPPERCASE) -> 422 berkode.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'HEMAT10', 'type' => 'fixed', 'value' => 5000,
        ])->assertStatus(422)->assertJsonPath('error_code', 'COUPON_DUPLICATE');

        $this->assertDatabaseHas('audit_logs', ['action' => 'coupon.created']);
    }

    public function test_admin_coupon_validation_rules(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        // Percent di luar 1-100.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'P101', 'type' => 'percent', 'value' => 101,
        ])->assertStatus(422)->assertJsonPath('error_code', 'VALIDATION_ERROR');

        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'P0', 'type' => 'percent', 'value' => 0,
        ])->assertStatus(422);

        // Fixed harus > 0.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'F0', 'type' => 'fixed', 'value' => 0,
        ])->assertStatus(422);

        // max_discount hanya untuk percent.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'FCAP', 'type' => 'fixed', 'value' => 5000, 'max_discount' => 1000,
        ])->assertStatus(422);

        // quota / per_user_limit harus > 0 bila diisi.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'Q0', 'type' => 'fixed', 'value' => 5000, 'quota' => 0,
        ])->assertStatus(422);

        // expires_at harus setelah starts_at.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'DATE1', 'type' => 'fixed', 'value' => 5000,
            'starts_at' => now()->addDays(2)->toISOString(),
            'expires_at' => now()->addDay()->toISOString(),
        ])->assertStatus(422);

        // Kode dengan karakter tidak valid.
        $this->actingAs($admin)->postJson('/api/v1/admin/coupons', [
            'code' => 'KODE SPASI', 'type' => 'fixed', 'value' => 5000,
        ])->assertStatus(422);
    }

    public function test_admin_can_update_and_delete_unused_coupon_but_not_used_one(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $coupon = Coupon::create([
            'code' => 'EDITME', 'type' => 'fixed', 'value' => 10000, 'is_active' => true,
        ]);

        $this->actingAs($admin)->putJson("/api/v1/admin/coupons/{$coupon->id}", [
            'value' => 15000, 'is_active' => false,
        ])->assertStatus(200)
            ->assertJsonPath('data.value', 15000)
            ->assertJsonPath('data.is_active', false);

        // Belum pernah dipakai: boleh dihapus.
        $unused = Coupon::create(['code' => 'UNUSED', 'type' => 'fixed', 'value' => 1000]);
        $this->actingAs($admin)->deleteJson("/api/v1/admin/coupons/{$unused->id}")->assertStatus(200);
        $this->assertDatabaseMissing('coupons', ['id' => $unused->id]);

        // Sudah dipakai checkout: hapus ditolak 422. fresh() wajib karena
        // instance lama masih mengira is_active = true (PUT mengubahnya
        // di database) sehingga update() tidak menganggapnya dirty.
        $coupon->fresh()->update(['is_active' => true]);
        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, 'EDITME')->assertStatus(201);
        $this->assertSame(1, $coupon->fresh()->used_count);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/coupons/{$coupon->id}")
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_IN_USE');
        $this->assertDatabaseHas('coupons', ['id' => $coupon->id]);
    }

    public function test_admin_can_show_coupon_detail_and_search_by_code(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $coupon = Coupon::create([
            'code' => 'HEMAT_10', 'type' => 'percent', 'value' => 10,
            'min_purchase' => 100000, 'quota' => 5, 'used_count' => 2, 'is_active' => true,
        ]);
        Coupon::create(['code' => 'HEMATX10', 'type' => 'fixed', 'value' => 5000]);
        Coupon::create(['code' => 'ONGKIR', 'type' => 'fixed', 'value' => 9000]);

        // Detail untuk halaman edit: admin boleh, pembeli ditolak,
        // id tidak dikenal 404.
        $this->actingAs($buyer)->getJson("/api/v1/admin/coupons/{$coupon->id}")
            ->assertStatus(403);
        $this->actingAs($admin)->getJson("/api/v1/admin/coupons/{$coupon->id}")
            ->assertStatus(200)
            ->assertJsonPath('data.id', $coupon->id)
            ->assertJsonPath('data.code', 'HEMAT_10')
            ->assertJsonPath('data.used_count', 2)
            ->assertJsonPath('data.quota', 5);
        $this->actingAs($admin)->getJson('/api/v1/admin/coupons/999999')
            ->assertStatus(404);

        // Pencarian kode case-insensitive.
        $this->actingAs($admin)->getJson('/api/v1/admin/coupons?search=ongkir')
            ->assertStatus(200)
            ->assertJsonCount(1, 'data.data')
            ->assertJsonPath('data.data.0.code', 'ONGKIR');

        // "_" adalah karakter kode yang sah, bukan wildcard LIKE:
        // mencari HEMAT_10 tidak boleh ikut menangkap HEMATX10.
        $this->actingAs($admin)->getJson('/api/v1/admin/coupons?search='.urlencode('hemat_10'))
            ->assertStatus(200)
            ->assertJsonCount(1, 'data.data')
            ->assertJsonPath('data.data.0.code', 'HEMAT_10');

        // "%" juga literal, bukan "semua kupon".
        $this->actingAs($admin)->getJson('/api/v1/admin/coupons?search='.urlencode('%'))
            ->assertStatus(200)
            ->assertJsonCount(0, 'data.data');
    }

    // -----------------------------------------------------------------
    // Preview
    // -----------------------------------------------------------------

    public function test_preview_calculates_discount_from_server_cart(): void
    {
        $buyer = User::factory()->create();
        $variant = $this->createRegularVariant(price: 200000);
        Coupon::create([
            'code' => 'HEMAT10', 'type' => 'percent', 'value' => 10,
            'max_discount' => 15000, 'is_active' => true,
        ]);

        $this->addToCart($buyer, $variant->id);

        // 10% dari 200.000 = 20.000, dibatasi cap 15.000.
        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'hemat10'])
            ->assertStatus(200)
            ->assertJsonPath('data.valid', true)
            ->assertJsonPath('data.code', 'HEMAT10')
            ->assertJsonPath('data.discount_amount', 15000)
            ->assertJsonPath('data.subtotal', 200000)
            ->assertJsonPath('data.new_subtotal', 185000);

        // Preview tidak mengonsumsi kuota.
        $this->assertSame(0, Coupon::query()->where('code', 'HEMAT10')->firstOrFail()->used_count);
        $this->assertSame(0, CouponUsage::query()->count());
    }

    public function test_preview_rejects_unknown_inactive_expired_and_not_started_coupons(): void
    {
        $buyer = User::factory()->create();
        $variant = $this->createRegularVariant(price: 200000);
        $this->addToCart($buyer, $variant->id);

        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'TIDAKADA'])
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_NOT_FOUND');

        Coupon::create(['code' => 'MATI', 'type' => 'fixed', 'value' => 1000, 'is_active' => false]);
        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'MATI'])
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_INACTIVE');

        Coupon::create([
            'code' => 'LEWAT', 'type' => 'fixed', 'value' => 1000,
            'expires_at' => now()->subHour(),
        ]);
        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'LEWAT'])
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_EXPIRED');

        Coupon::create([
            'code' => 'NANTI', 'type' => 'fixed', 'value' => 1000,
            'starts_at' => now()->addDay(),
        ]);
        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'NANTI'])
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_NOT_STARTED');
    }

    // -----------------------------------------------------------------
    // Checkout: perhitungan diskon & total
    // -----------------------------------------------------------------

    public function test_percent_coupon_with_cap_and_total_after_discount(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);
        $coupon = Coupon::create([
            'code' => 'PERSEN10', 'type' => 'percent', 'value' => 10,
            'max_discount' => 15000, 'is_active' => true,
        ]);

        $this->addToCart($buyer, $variant->id);
        $res = $this->checkout($buyer, $address->id, 'persen10');

        // Subtotal 200.000, diskon capped 15.000, ongkir Jakarta JNE REG
        // 18.000, service fee QRIS 0,7% dari (185.000 + 18.000) = 1.421.
        $res->assertStatus(201)
            ->assertJsonPath('data.subtotal', 200000)
            ->assertJsonPath('data.discount_amount', 15000)
            ->assertJsonPath('data.coupon_code', 'PERSEN10')
            ->assertJsonPath('data.shipping_cost', 18000)
            ->assertJsonPath('data.service_fee', 1421)
            ->assertJsonPath('data.total_amount', 185000 + 18000 + 1421)
            ->assertJsonPath('data.payment.amount', 185000 + 18000 + 1421);

        // Charge mock memakai total setelah diskon (tertera di QRIS string).
        $order = Order::query()->with('payment')->findOrFail($res->json('data.id'));
        $this->assertStringContainsString((string) $order->total_amount, (string) $order->payment->qris_string);
        $this->assertSame($coupon->id, $order->coupon_id);
        $this->assertSame(1, $coupon->fresh()->used_count);
        $this->assertDatabaseHas('coupon_usages', [
            'coupon_id' => $coupon->id, 'user_id' => $buyer->id,
            'order_id' => $order->id, 'discount_amount' => 15000,
        ]);
    }

    public function test_fixed_coupon_discount_never_exceeds_subtotal(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 50000);
        Coupon::create(['code' => 'GEDE', 'type' => 'fixed', 'value' => 999999, 'is_active' => true]);

        $this->addToCart($buyer, $variant->id);
        $res = $this->checkout($buyer, $address->id, 'GEDE');

        // Diskon dibatasi subtotal: total = 0 + ongkir + fee(ongkir).
        $res->assertStatus(201)
            ->assertJsonPath('data.discount_amount', 50000)
            ->assertJsonPath('data.total_amount', 18000 + (int) round(18000 * 0.007));
    }

    public function test_checkout_without_coupon_keeps_existing_totals(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, null)
            ->assertStatus(201)
            ->assertJsonPath('data.discount_amount', 0)
            ->assertJsonPath('data.coupon_code', null)
            ->assertJsonPath('data.total_amount', 200000 + 18000 + (int) round(218000 * 0.007));
    }

    // -----------------------------------------------------------------
    // Checkout: penolakan kelayakan
    // -----------------------------------------------------------------

    public function test_checkout_rejects_when_min_purchase_not_met(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 50000);
        $coupon = Coupon::create([
            'code' => 'MIN100', 'type' => 'fixed', 'value' => 5000,
            'min_purchase' => 100000, 'is_active' => true,
        ]);

        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, 'MIN100')
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_MIN_PURCHASE_NOT_MET');

        // Transaksi rollback: tidak ada order, kuota tidak terpakai.
        $this->assertSame(0, Order::query()->count());
        $this->assertSame(0, $coupon->fresh()->used_count);
    }

    public function test_checkout_rejects_expired_inactive_and_not_started_coupons(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);

        Coupon::create(['code' => 'MATI2', 'type' => 'fixed', 'value' => 1000, 'is_active' => false]);
        Coupon::create(['code' => 'LEWAT2', 'type' => 'fixed', 'value' => 1000, 'expires_at' => now()->subMinute()]);
        Coupon::create(['code' => 'NANTI2', 'type' => 'fixed', 'value' => 1000, 'starts_at' => now()->addHour()]);

        foreach (['MATI2' => 'COUPON_INACTIVE', 'LEWAT2' => 'COUPON_EXPIRED', 'NANTI2' => 'COUPON_NOT_STARTED'] as $code => $errorCode) {
            $this->addToCart($buyer, $variant->id);
            $this->checkout($buyer, $address->id, $code)
                ->assertStatus(422)->assertJsonPath('error_code', $errorCode);
            $this->actingAs($buyer)->deleteJson('/api/v1/cart')->assertStatus(200);
        }

        $this->assertSame(0, Order::query()->count());
    }

    public function test_last_quota_race_second_checkout_fails(): void
    {
        $coupon = Coupon::create([
            'code' => 'SATU', 'type' => 'fixed', 'value' => 10000,
            'quota' => 1, 'is_active' => true,
        ]);
        $variant = $this->createRegularVariant(price: 200000);

        $buyer1 = User::factory()->create();
        $buyer2 = User::factory()->create();
        $address1 = $this->createAddress($buyer1);
        $address2 = $this->createAddress($buyer2);

        $this->addToCart($buyer1, $variant->id);
        $this->addToCart($buyer2, $variant->id);

        // Pembeli pertama mengambil kuota terakhir.
        $this->checkout($buyer1, $address1->id, 'SATU')->assertStatus(201);
        $this->assertSame(1, $coupon->fresh()->used_count);

        // Pembeli kedua ditolak karena baris kupon dikunci saat checkout
        // pertama mengonsumsi kuota (lockForUpdate di dalam transaksi).
        $this->checkout($buyer2, $address2->id, 'SATU')
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_QUOTA_EXHAUSTED');

        $this->assertSame(1, $coupon->fresh()->used_count);
        $this->assertSame(1, Order::query()->where('coupon_id', $coupon->id)->count());
    }

    public function test_per_user_limit_is_enforced(): void
    {
        $buyer = User::factory()->create();
        $other = User::factory()->create();
        $address = $this->createAddress($buyer);
        $otherAddress = $this->createAddress($other);
        $variant = $this->createRegularVariant(price: 200000);
        Coupon::create([
            'code' => 'SEKALI', 'type' => 'fixed', 'value' => 10000,
            'per_user_limit' => 1, 'is_active' => true,
        ]);

        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, 'SEKALI')->assertStatus(201);

        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, 'SEKALI')
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_USER_LIMIT_REACHED');

        // User lain masih boleh memakai kupon yang sama.
        $this->addToCart($other, $variant->id);
        $this->checkout($other, $otherAddress->id, 'SEKALI')->assertStatus(201);
    }

    public function test_regular_only_coupon_rejects_cart_with_war_item(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 500000);

        $warEvent = WarEvent::create([
            'title' => 'Coupon Drop', 'slug' => 'coupon-drop',
            'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active, 'checkout_mode' => WarCheckoutMode::Direct,
        ]);
        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id, 'war_price' => 250000,
            'allocated_stock' => 5, 'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);

        Coupon::create([
            'code' => 'REGULER', 'type' => 'fixed', 'value' => 10000,
            'applies_to' => 'regular_only', 'is_active' => true,
        ]);
        Coupon::create([
            'code' => 'SEMUA', 'type' => 'fixed', 'value' => 10000,
            'applies_to' => 'all', 'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'war_event_item_id' => $warItem->id, 'qty' => 1,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/coupons/preview', ['code' => 'REGULER'])
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_NOT_APPLICABLE');

        $this->checkout($buyer, $address->id, 'REGULER')
            ->assertStatus(422)->assertJsonPath('error_code', 'COUPON_NOT_APPLICABLE');

        // Kupon 'all' tetap boleh untuk item war.
        $this->checkout($buyer, $address->id, 'SEMUA')
            ->assertStatus(201)->assertJsonPath('data.discount_amount', 10000);
    }

    // -----------------------------------------------------------------
    // Pengembalian kuota
    // -----------------------------------------------------------------

    public function test_quota_returns_after_order_expires_and_release_is_idempotent(): void
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);
        $coupon = Coupon::create([
            'code' => 'BALIK', 'type' => 'fixed', 'value' => 10000,
            'quota' => 1, 'is_active' => true,
        ]);

        $this->addToCart($buyer, $variant->id);
        $res = $this->checkout($buyer, $address->id, 'BALIK');
        $res->assertStatus(201);
        $orderId = (int) $res->json('data.id');
        $this->assertSame(1, $coupon->fresh()->used_count);

        $this->travel(16)->minutes();
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->travelBack();

        $this->assertSame(0, $coupon->fresh()->used_count);
        $this->assertDatabaseMissing('coupon_usages', ['order_id' => $orderId]);
        // Snapshot pada order tetap tersimpan sebagai riwayat.
        $this->assertSame('BALIK', Order::query()->findOrFail($orderId)->coupon_code);

        // Release kedua tidak mengembalikan kuota dua kali / tidak negatif.
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->assertSame(0, $coupon->fresh()->used_count);

        // Kuota yang kembali bisa dipakai lagi.
        $this->addToCart($buyer, $variant->id);
        $this->checkout($buyer, $address->id, 'BALIK')->assertStatus(201);
        $this->assertSame(1, $coupon->fresh()->used_count);
    }

    public function test_quota_consumed_in_approval_mode_and_returned_on_reject(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 500000);

        $warEvent = WarEvent::create([
            'title' => 'Approval Coupon Drop', 'slug' => 'approval-coupon-drop',
            'start_at' => now()->subMinutes(5), 'end_at' => now()->addHour(),
            'allow_cod' => false, 'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active, 'checkout_mode' => WarCheckoutMode::Approval,
        ]);
        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id, 'war_price' => 250000,
            'allocated_stock' => 5, 'remaining_stock' => 5, 'max_qty_per_user' => 1,
        ]);

        $coupon = Coupon::create([
            'code' => 'ANTRE', 'type' => 'fixed', 'value' => 20000,
            'quota' => 1, 'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'war_event_item_id' => $warItem->id, 'qty' => 1,
        ])->assertStatus(201);

        $res = $this->checkout($buyer, $address->id, 'ANTRE');
        $res->assertStatus(201)
            ->assertJsonPath('data.status', OrderStatus::PendingApproval->value)
            ->assertJsonPath('data.discount_amount', 20000);

        // Kuota sudah terpakai walau order masih menunggu persetujuan.
        $this->assertSame(1, $coupon->fresh()->used_count);

        $orderId = (int) $res->json('data.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/reject", [
            'reason' => 'Stok dialokasikan untuk pembeli lain.',
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Rejected->value);

        $this->assertSame(0, $coupon->fresh()->used_count);
        $this->assertDatabaseMissing('coupon_usages', ['order_id' => $orderId]);
    }

    public function test_quota_returns_when_admin_cancels_order(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);
        $variant = $this->createRegularVariant(price: 200000);
        $coupon = Coupon::create(['code' => 'BATAL', 'type' => 'fixed', 'value' => 10000, 'is_active' => true]);

        $this->addToCart($buyer, $variant->id);
        $res = $this->checkout($buyer, $address->id, 'BATAL');
        $res->assertStatus(201);
        $orderId = (int) $res->json('data.id');

        $this->actingAs($admin)->patchJson("/api/v1/admin/orders/{$orderId}/status", [
            'status' => 'cancelled',
        ])->assertStatus(200);

        $this->assertSame(0, $coupon->fresh()->used_count);
        $this->assertDatabaseMissing('coupon_usages', ['order_id' => $orderId]);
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
            'name' => 'Produk Kupon '.uniqid(),
            'slug' => 'produk-kupon-'.uniqid(),
            'is_active' => true,
        ]);

        return $product->variants()->create([
            'sku' => 'KPN-'.uniqid(),
            'name' => 'Size L',
            'price' => $price,
            'weight_gram' => 600,
            'stock_regular' => 50,
            'is_active' => true,
        ]);
    }

    private function addToCart(User $buyer, int $variantId): void
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variantId, 'qty' => 1,
        ])->assertStatus(201);
    }

    private function checkout(User $buyer, int $addressId, ?string $couponCode)
    {
        $payload = [
            'address_id' => $addressId,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ];
        if ($couponCode !== null) {
            $payload['coupon_code'] = $couponCode;
        }

        return $this->actingAs($buyer)->postJson('/api/v1/checkout', $payload);
    }
}
