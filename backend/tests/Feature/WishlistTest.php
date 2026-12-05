<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\User;
use App\Models\Wishlist;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WishlistTest extends TestCase
{
    use RefreshDatabase;

    public function test_add_list_ids_then_remove_returns_empty(): void
    {
        $user = User::factory()->create();
        $product = $this->makeProduct();

        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => $product->id,
        ])->assertStatus(201)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.product_id', $product->id)
            ->assertJsonPath('data.product.slug', $product->slug)
            ->assertJsonPath('data.product.min_price', 150000)
            ->assertJsonPath('data.product.total_stock', 7)
            ->assertJsonPath('data.product.is_active', true);

        $this->actingAs($user)->getJson('/api/v1/wishlist')
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('data.data.0.product_id', $product->id)
            ->assertJsonPath('data.data.0.product.thumbnail_url', 'https://cdn.test/first.jpg');

        $this->actingAs($user)->getJson('/api/v1/wishlist/ids')
            ->assertStatus(200)
            ->assertJsonPath('data', [$product->id]);

        $this->actingAs($user)->deleteJson("/api/v1/wishlist/items/{$product->id}")
            ->assertStatus(200)
            ->assertJsonPath('data.product_id', $product->id);

        $this->actingAs($user)->getJson('/api/v1/wishlist')
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 0);
        $this->actingAs($user)->getJson('/api/v1/wishlist/ids')
            ->assertStatus(200)
            ->assertJsonPath('data', []);

        // Hapus kedua kali tetap sukses (idempoten).
        $this->actingAs($user)->deleteJson("/api/v1/wishlist/items/{$product->id}")
            ->assertStatus(200);
    }

    public function test_adding_twice_keeps_single_row(): void
    {
        $user = User::factory()->create();
        $product = $this->makeProduct();

        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => $product->id,
        ])->assertStatus(201);

        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => $product->id,
        ])->assertStatus(200)
            ->assertJsonPath('data.product_id', $product->id);

        $this->assertSame(1, Wishlist::query()
            ->where('user_id', $user->id)
            ->where('product_id', $product->id)
            ->count());
    }

    public function test_other_user_cannot_see_or_remove_wishlist(): void
    {
        $owner = User::factory()->create();
        $stranger = User::factory()->create();
        $product = $this->makeProduct();

        $this->actingAs($owner)->postJson('/api/v1/wishlist/items', [
            'product_id' => $product->id,
        ])->assertStatus(201);

        // User lain: daftar & ids kosong.
        $this->actingAs($stranger)->getJson('/api/v1/wishlist')
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 0);
        $this->actingAs($stranger)->getJson('/api/v1/wishlist/ids')
            ->assertStatus(200)
            ->assertJsonPath('data', []);

        // Hapus oleh user lain tidak menyentuh baris pemilik.
        $this->actingAs($stranger)->deleteJson("/api/v1/wishlist/items/{$product->id}")
            ->assertStatus(200);

        $this->assertDatabaseHas('wishlists', [
            'user_id' => $owner->id,
            'product_id' => $product->id,
        ]);
        $this->actingAs($owner)->getJson('/api/v1/wishlist/ids')
            ->assertStatus(200)
            ->assertJsonPath('data', [$product->id]);
    }

    public function test_missing_or_inactive_product_returns_404(): void
    {
        $user = User::factory()->create();
        $inactive = $this->makeProduct(isActive: false);

        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => 999999,
        ])->assertStatus(404)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error_code', 'PRODUCT_NOT_FOUND');

        // Keputusan: produk nonaktif tidak bisa ditambahkan (404 yang sama).
        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => $inactive->id,
        ])->assertStatus(404)
            ->assertJsonPath('error_code', 'PRODUCT_NOT_FOUND');

        $this->assertSame(0, Wishlist::query()->count());
    }

    public function test_product_deactivated_after_wishlist_still_listed_as_inactive(): void
    {
        $user = User::factory()->create();
        $product = $this->makeProduct();

        $this->actingAs($user)->postJson('/api/v1/wishlist/items', [
            'product_id' => $product->id,
        ])->assertStatus(201);

        $product->update(['is_active' => false]);

        $this->actingAs($user)->getJson('/api/v1/wishlist')
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('data.data.0.product.is_active', false);
    }

    public function test_guest_cannot_access_wishlist_endpoints(): void
    {
        $this->getJson('/api/v1/wishlist')->assertStatus(401);
        $this->getJson('/api/v1/wishlist/ids')->assertStatus(401);
        $this->postJson('/api/v1/wishlist/items', ['product_id' => 1])->assertStatus(401);
        $this->deleteJson('/api/v1/wishlist/items/1')->assertStatus(401);
    }

    private function makeProduct(bool $isActive = true): Product
    {
        $product = Product::create([
            'name' => 'Wishlist Tee',
            'slug' => 'wishlist-tee-'.uniqid(),
            'description' => 'Kaos uji wishlist',
            'thumbnail_url' => 'https://cdn.test/thumb.jpg',
            'is_active' => $isActive,
        ]);

        $product->images()->createMany([
            ['url' => 'https://cdn.test/first.jpg', 'sort_order' => 0],
            ['url' => 'https://cdn.test/second.jpg', 'sort_order' => 1],
        ]);

        // Varian termurah aktif 150rb; total stok aktif 5 + 2 = 7.
        $product->variants()->createMany([
            [
                'sku' => 'WT-M-'.uniqid(),
                'name' => 'M',
                'price' => 175000,
                'weight_gram' => 300,
                'stock_regular' => 5,
                'is_active' => true,
            ],
            [
                'sku' => 'WT-L-'.uniqid(),
                'name' => 'L',
                'price' => 150000,
                'weight_gram' => 320,
                'stock_regular' => 2,
                'is_active' => true,
            ],
            [
                'sku' => 'WT-XL-'.uniqid(),
                'name' => 'XL',
                'price' => 100000,
                'weight_gram' => 340,
                'stock_regular' => 99,
                'is_active' => false,
            ],
        ]);

        return $product;
    }
}
