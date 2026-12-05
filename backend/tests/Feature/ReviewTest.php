<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Review;
use App\Models\User;
use App\Notifications\AdminNewReview;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ReviewTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_cannot_create_review_or_upload_image(): void
    {
        $this->postJson('/api/v1/reviews', ['order_item_id' => 1, 'rating' => 5])->assertStatus(401);
        $this->postJson('/api/v1/reviews/upload-image', [])->assertStatus(401);
        $this->getJson('/api/v1/reviews/mine')->assertStatus(401);
    }

    public function test_buyer_can_review_shipped_and_completed_orders(): void
    {
        $buyer = User::factory()->create();
        [, $shippedItem] = $this->makeOrderWithItem($buyer, OrderStatus::Shipped);
        [, $completedItem] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $shippedItem->id,
            'rating' => 5,
            'body' => 'Bahan bagus, jahitan rapi.',
        ])->assertStatus(201)
            ->assertJsonPath('data.rating', 5)
            ->assertJsonPath('data.status', 'visible')
            ->assertJsonPath('data.order_item_id', $shippedItem->id);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $completedItem->id,
            'rating' => 4,
        ])->assertStatus(201);

        $this->assertDatabaseCount('reviews', 2);
    }

    public function test_review_rejected_when_order_not_yet_shipped(): void
    {
        $buyer = User::factory()->create();

        foreach ([OrderStatus::PendingPayment, OrderStatus::Paid, OrderStatus::Processing, OrderStatus::Cancelled] as $status) {
            [, $item] = $this->makeOrderWithItem($buyer, $status);

            $this->actingAs($buyer)->postJson('/api/v1/reviews', [
                'order_item_id' => $item->id,
                'rating' => 5,
            ])->assertStatus(422)
                ->assertJsonPath('error_code', 'REVIEW_NOT_ALLOWED');
        }

        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_cannot_review_another_users_order_item(): void
    {
        $buyer = User::factory()->create();
        $stranger = User::factory()->create();
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        // 404 (bukan 403) agar keberadaan item pesanan orang lain tidak bocor.
        $this->actingAs($stranger)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id,
            'rating' => 5,
        ])->assertStatus(404);

        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_second_review_for_same_order_item_rejected(): void
    {
        $buyer = User::factory()->create();
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id,
            'rating' => 5,
        ])->assertStatus(201);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id,
            'rating' => 1,
        ])->assertStatus(422)
            ->assertJsonPath('error_code', 'REVIEW_ALREADY_EXISTS');

        $this->assertDatabaseCount('reviews', 1);
    }

    public function test_product_is_derived_server_side_and_body_is_sanitized(): void
    {
        $buyer = User::factory()->create();
        [$product, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);
        $otherProduct = Product::create([
            'name' => 'Produk Lain',
            'slug' => 'produk-lain-'.uniqid(),
            'is_active' => true,
        ]);

        // product_id palsu dari klien harus diabaikan server.
        $res = $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id,
            'product_id' => $otherProduct->id,
            'rating' => 5,
            'body' => '<script>alert(1)</script>Halo <b>bagus</b>',
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('data.product_id', $product->id);

        $stored = Review::query()->firstOrFail();
        $this->assertSame($product->id, $stored->product_id);
        $this->assertStringNotContainsString('<', (string) $stored->body);
        $this->assertStringContainsString('Halo bagus', (string) $stored->body);
    }

    public function test_rating_and_body_validation(): void
    {
        $buyer = User::factory()->create();
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 0,
        ])->assertStatus(422);
        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 6,
        ])->assertStatus(422);
        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 5, 'body' => str_repeat('a', 1001),
        ])->assertStatus(422);
        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 5, 'image_url' => 'bukan-url',
        ])->assertStatus(422);

        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_owner_can_update_and_delete_but_stranger_cannot(): void
    {
        $buyer = User::factory()->create();
        $stranger = User::factory()->create();
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $reviewId = (int) $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 3, 'body' => 'Biasa saja',
        ])->assertStatus(201)->json('data.id');

        $this->actingAs($stranger)->putJson("/api/v1/reviews/{$reviewId}", ['rating' => 5])
            ->assertStatus(404);
        $this->actingAs($stranger)->deleteJson("/api/v1/reviews/{$reviewId}")
            ->assertStatus(404);

        $this->actingAs($buyer)->putJson("/api/v1/reviews/{$reviewId}", [
            'rating' => 5, 'body' => '<i>Setelah dipakai seminggu</i> ternyata nyaman',
        ])->assertStatus(200)
            ->assertJsonPath('data.rating', 5)
            ->assertJsonPath('data.body', 'Setelah dipakai seminggu ternyata nyaman');

        $this->actingAs($buyer)->deleteJson("/api/v1/reviews/{$reviewId}")->assertStatus(200);
        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_public_list_masks_buyer_name_and_summary_is_correct(): void
    {
        $buyerA = User::factory()->create(['name' => 'Budi Santoso']);
        $buyerB = User::factory()->create(['name' => 'Sari Wulandari']);
        $buyerC = User::factory()->create(['name' => 'Andi Pratama']);

        [$product, $itemA] = $this->makeOrderWithItem($buyerA, OrderStatus::Completed);
        [, $itemB] = $this->makeOrderWithItem($buyerB, OrderStatus::Completed, $product);
        [, $itemC] = $this->makeOrderWithItem($buyerC, OrderStatus::Completed, $product);

        $this->actingAs($buyerA)->postJson('/api/v1/reviews', ['order_item_id' => $itemA->id, 'rating' => 5, 'body' => 'Mantap'])->assertStatus(201);
        $this->actingAs($buyerB)->postJson('/api/v1/reviews', ['order_item_id' => $itemB->id, 'rating' => 4])->assertStatus(201);
        $this->actingAs($buyerC)->postJson('/api/v1/reviews', ['order_item_id' => $itemC->id, 'rating' => 4])->assertStatus(201);

        $res = $this->getJson("/api/v1/products/{$product->slug}/reviews");
        $res->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 3)
            ->assertJsonPath('meta.review_summary.count', 3)
            ->assertJsonPath('meta.review_summary.distribution.5', 1)
            ->assertJsonPath('meta.review_summary.distribution.4', 2)
            ->assertJsonPath('meta.review_summary.distribution.1', 0);
        $this->assertEqualsWithDelta(4.33, (float) $res->json('meta.review_summary.average'), 0.001);

        // Nama tersamar, tanpa user_id/email di payload publik.
        $names = collect($res->json('data.data'))->pluck('buyer_name')->all();
        $this->assertContains('Budi S***', $names);
        $this->assertContains('Sari W***', $names);
        $first = $res->json('data.data.0');
        $this->assertArrayNotHasKey('user_id', $first);
        $this->assertArrayNotHasKey('email', $first);

        // productDetail membawa review_summary yang sama.
        $detail = $this->getJson("/api/v1/products/{$product->slug}");
        $detail->assertStatus(200)
            ->assertJsonPath('data.review_summary.count', 3)
            ->assertJsonPath('data.review_summary.distribution.5', 1);
        $this->assertEqualsWithDelta(4.33, (float) $detail->json('data.review_summary.average'), 0.001);
    }

    public function test_hidden_review_disappears_from_public_list_and_summary(): void
    {
        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        [$product, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $reviewId = (int) $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 1, 'body' => 'Kecewa',
        ])->assertStatus(201)->json('data.id');

        $this->actingAs($admin)->patchJson("/api/v1/admin/reviews/{$reviewId}/moderate", [
            'status' => 'hidden',
        ])->assertStatus(200)->assertJsonPath('data.status', 'hidden');

        $this->getJson("/api/v1/products/{$product->slug}/reviews")
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 0)
            ->assertJsonPath('meta.review_summary.count', 0)
            ->assertJsonPath('meta.review_summary.average', null);

        $this->getJson("/api/v1/products/{$product->slug}")
            ->assertStatus(200)
            ->assertJsonPath('data.review_summary.count', 0);

        // Moderasi tercatat di audit log.
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'review.moderated',
            'subject_id' => (string) $reviewId,
            'actor_id' => $admin->id,
        ]);

        // Admin bisa menampilkan kembali.
        $this->actingAs($admin)->patchJson("/api/v1/admin/reviews/{$reviewId}/moderate", [
            'status' => 'visible',
        ])->assertStatus(200);
        $this->getJson("/api/v1/products/{$product->slug}/reviews")
            ->assertJsonPath('meta.pagination.total', 1);
    }

    public function test_admin_endpoints_require_staff_role_and_support_filter_and_delete(): void
    {
        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $reviewId = (int) $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 2,
        ])->assertStatus(201)->json('data.id');

        // Pembeli biasa tidak boleh masuk endpoint admin.
        $this->actingAs($buyer)->getJson('/api/v1/admin/reviews')->assertStatus(403);
        $this->actingAs($buyer)->patchJson("/api/v1/admin/reviews/{$reviewId}/moderate", ['status' => 'hidden'])->assertStatus(403);
        $this->actingAs($buyer)->deleteJson("/api/v1/admin/reviews/{$reviewId}")->assertStatus(403);

        // Filter status.
        $this->actingAs($admin)->getJson('/api/v1/admin/reviews?status=visible')
            ->assertStatus(200)->assertJsonPath('meta.pagination.total', 1);
        $this->actingAs($admin)->getJson('/api/v1/admin/reviews?status=hidden')
            ->assertStatus(200)->assertJsonPath('meta.pagination.total', 0);
        $this->actingAs($admin)->getJson('/api/v1/admin/reviews?status=aneh')->assertStatus(422);

        // Payload admin memuat identitas pembeli + produk untuk moderasi.
        $this->actingAs($owner)->getJson('/api/v1/admin/reviews')
            ->assertStatus(200)
            ->assertJsonPath('data.data.0.user.email', $buyer->email);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/reviews/{$reviewId}")->assertStatus(200);
        $this->assertDatabaseCount('reviews', 0);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'review.deleted',
            'subject_id' => (string) $reviewId,
        ]);
    }

    public function test_new_review_notifies_admin_and_owner_only(): void
    {
        Notification::fake();

        $buyer = User::factory()->create();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        [, $item] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', [
            'order_item_id' => $item->id, 'rating' => 5,
        ])->assertStatus(201);

        Notification::assertSentTo($admin, AdminNewReview::class, function ($notification, $channels) {
            $data = $notification->toDatabase($notification);

            return $channels === ['database']
                && $data['event'] === 'admin_new_review'
                && $data['rating'] === 5
                && $data['url'] === '/admin';
        });
        Notification::assertSentTo($owner, AdminNewReview::class);
        Notification::assertNotSentTo($buyer, AdminNewReview::class);
    }

    public function test_mine_returns_only_own_reviews_filtered_by_order_items(): void
    {
        $buyer = User::factory()->create();
        $other = User::factory()->create();
        [, $itemA] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);
        [, $itemB] = $this->makeOrderWithItem($buyer, OrderStatus::Completed);
        [, $itemOther] = $this->makeOrderWithItem($other, OrderStatus::Completed);

        $this->actingAs($buyer)->postJson('/api/v1/reviews', ['order_item_id' => $itemA->id, 'rating' => 5])->assertStatus(201);
        $this->actingAs($buyer)->postJson('/api/v1/reviews', ['order_item_id' => $itemB->id, 'rating' => 4])->assertStatus(201);
        $this->actingAs($other)->postJson('/api/v1/reviews', ['order_item_id' => $itemOther->id, 'rating' => 3])->assertStatus(201);

        $this->actingAs($buyer)->getJson('/api/v1/reviews/mine')
            ->assertStatus(200)->assertJsonPath('meta.pagination.total', 2);

        $this->actingAs($buyer)->getJson("/api/v1/reviews/mine?order_item_ids={$itemA->id}")
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('data.data.0.order_item_id', $itemA->id);

        $this->actingAs($buyer)->getJson('/api/v1/reviews/mine?order_item_ids=abc')->assertStatus(422);
    }

    public function test_upload_image_accepts_real_image_and_rejects_non_image(): void
    {
        Storage::fake('public');
        $buyer = User::factory()->create();

        $res = $this->actingAs($buyer)->post('/api/v1/reviews/upload-image', [
            'image' => UploadedFile::fake()->image('foto.jpg', 100, 100),
        ]);

        $res->assertStatus(201)
            ->assertJsonStructure(['data' => ['path', 'url']]);
        Storage::disk('public')->assertExists($res->json('data.path'));

        $this->actingAs($buyer)->post('/api/v1/reviews/upload-image', [
            'image' => UploadedFile::fake()->create('jahat.php', 10, 'application/x-php'),
        ])->assertStatus(422);
    }

    /**
     * Buat produk + varian + pesanan berstatus tertentu + 1 item.
     *
     * @return array{0: Product, 1: OrderItem}
     */
    private function makeOrderWithItem(User $buyer, OrderStatus $status, ?Product $product = null): array
    {
        $product ??= Product::create([
            'name' => 'Produk Uji '.uniqid(),
            'slug' => 'produk-uji-'.uniqid(),
            'description' => 'Deskripsi produk uji untuk ulasan.',
            'is_active' => true,
        ]);

        $variant = $product->variants()->create([
            'sku' => 'SKU-'.uniqid(),
            'name' => 'Size L',
            'price' => 150000,
            'weight_gram' => 300,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $order = Order::create([
            'order_number' => 'WD-TEST-'.uniqid(),
            'user_id' => $buyer->id,
            'shipping_address_snapshot' => [
                'recipient_name' => $buyer->name,
                'phone' => $buyer->phone,
                'province' => 'DKI Jakarta',
                'city' => 'Jakarta Selatan',
                'district' => 'Setiabudi',
                'postal_code' => '12910',
                'full_address' => 'Jl. Sudirman No. 1',
            ],
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'shipping_cost' => 10000,
            'subtotal' => 150000,
            'service_fee' => 0,
            'total_amount' => 160000,
            'payment_method' => PaymentMethod::Qris,
            'status' => $status,
        ]);

        $item = $order->items()->create([
            'product_variant_id' => $variant->id,
            'product_name_snapshot' => $product->name,
            'variant_name_snapshot' => $variant->name,
            'unit_price' => 150000,
            'qty' => 1,
            'line_total' => 150000,
        ]);

        return [$product, $item];
    }
}
