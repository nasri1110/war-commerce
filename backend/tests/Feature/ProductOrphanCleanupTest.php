<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\WarEvent;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductOrphanCleanupTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => UserRole::Admin]);
    }

    private function makeProduct(?Category $category, bool $active = false, bool $withImage = false): Product
    {
        $product = Product::create([
            'category_id' => $category?->id,
            'name' => 'Produk Uji Yatim',
            'slug' => 'produk-yatim-'.strtolower(Str::random(6)),
            'description' => 'Deskripsi produk uji yatim yang cukup panjang.',
            'thumbnail_url' => $withImage ? 'https://example.com/gambar.jpg' : null,
            'is_active' => $active,
        ]);

        if ($withImage) {
            $product->images()->create(['url' => 'https://example.com/gambar.jpg', 'sort_order' => 0]);
        }

        return $product;
    }

    private function makeVariant(Product $product): ProductVariant
    {
        return $product->variants()->create([
            'sku' => 'YTM-'.strtoupper(Str::random(6)),
            'name' => 'Default',
            'price' => 100000,
            'weight_gram' => 500,
            'stock_regular' => 5,
            'is_active' => true,
        ]);
    }

    private function makeOrderItem(ProductVariant $variant): OrderItem
    {
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $order = Order::create([
            'order_number' => 'ORD-'.strtoupper(Str::random(8)),
            'user_id' => $buyer->id,
            'shipping_address_snapshot' => ['city' => 'Bandung'],
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'shipping_cost' => 10000,
            'subtotal' => 100000,
            'total_amount' => 110000,
            'payment_method' => 'qris',
            'status' => 'paid',
        ]);

        return OrderItem::create([
            'order_id' => $order->id,
            'product_variant_id' => $variant->id,
            'product_name_snapshot' => 'Produk Uji Yatim',
            'variant_name_snapshot' => 'Default',
            'unit_price' => 100000,
            'qty' => 1,
            'line_total' => 100000,
        ]);
    }

    private function makeWarEvent(WarEventStatus $status, ProductVariant $variant): WarEvent
    {
        $event = WarEvent::create([
            'title' => 'War Uji',
            'slug' => 'war-uji-'.strtolower(Str::random(6)),
            'start_at' => now()->subHour(),
            'end_at' => now()->addHours(2),
            'status' => $status,
        ]);

        $event->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 90000,
            'allocated_stock' => 5,
            'remaining_stock' => 5,
            'max_qty_per_user' => 1,
        ]);

        return $event;
    }

    // ---- Activation guard ----

    public function test_activation_blocked_without_category(): void
    {
        $product = $this->makeProduct(null, active: false, withImage: true);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$product->id}", ['is_active' => true])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PRODUCT_NOT_ACTIVATABLE');

        $this->assertFalse($product->fresh()->is_active);
    }

    public function test_activation_blocked_without_image(): void
    {
        $category = Category::create(['name' => 'Atasan', 'slug' => 'atasan']);
        $product = $this->makeProduct($category, active: false, withImage: false);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$product->id}", ['is_active' => true])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'PRODUCT_NOT_ACTIVATABLE');

        $this->assertFalse($product->fresh()->is_active);
    }

    public function test_activation_allowed_when_category_and_image_supplied_in_same_payload(): void
    {
        $category = Category::create(['name' => 'Atasan', 'slug' => 'atasan']);
        $product = $this->makeProduct(null, active: false, withImage: false);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$product->id}", [
                'is_active' => true,
                'category_id' => $category->id,
                'images' => ['https://example.com/baru.jpg'],
            ])
            ->assertOk();

        $fresh = $product->fresh();
        $this->assertTrue($fresh->is_active);
        $this->assertSame($category->id, $fresh->category_id);
        $this->assertSame('https://example.com/baru.jpg', $fresh->thumbnail_url);
    }

    public function test_activation_allowed_for_complete_product(): void
    {
        $category = Category::create(['name' => 'Atasan', 'slug' => 'atasan']);
        $product = $this->makeProduct($category, active: false, withImage: true);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$product->id}", ['is_active' => true])
            ->assertOk();

        $this->assertTrue($product->fresh()->is_active);
    }

    public function test_orphan_product_stays_editable_without_activation(): void
    {
        $product = $this->makeProduct(null, active: false, withImage: false);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$product->id}", ['name' => 'Nama Baru Yatim'])
            ->assertOk();

        $this->assertSame('Nama Baru Yatim', $product->fresh()->name);
    }

    // ---- Cleanup command ----

    public function test_cleanup_deletes_orphan_without_orders(): void
    {
        $product = $this->makeProduct(null);
        $variant = $this->makeVariant($product);

        $this->artisan('products:cleanup-orphans')->assertSuccessful();

        $this->assertDatabaseMissing('products', ['id' => $product->id]);
        $this->assertDatabaseMissing('product_variants', ['id' => $variant->id]);
    }

    public function test_cleanup_keeps_orphan_with_order_history(): void
    {
        $product = $this->makeProduct(null);
        $variant = $this->makeVariant($product);
        $this->makeOrderItem($variant);

        $this->artisan('products:cleanup-orphans')->assertSuccessful();

        $this->assertDatabaseHas('products', ['id' => $product->id]);
        $this->assertDatabaseHas('order_items', ['product_variant_id' => $variant->id]);
    }

    public function test_cleanup_keeps_orphan_in_active_war_event(): void
    {
        $product = $this->makeProduct(null);
        $variant = $this->makeVariant($product);
        $this->makeWarEvent(WarEventStatus::Active, $variant);

        $this->artisan('products:cleanup-orphans')->assertSuccessful();

        $this->assertDatabaseHas('products', ['id' => $product->id]);
        $this->assertDatabaseHas('war_event_items', ['product_variant_id' => $variant->id]);
    }

    public function test_cleanup_deletes_orphan_in_ended_war_event_with_items(): void
    {
        $product = $this->makeProduct(null);
        $variant = $this->makeVariant($product);
        $this->makeWarEvent(WarEventStatus::Ended, $variant);

        $this->artisan('products:cleanup-orphans')->assertSuccessful();

        $this->assertDatabaseMissing('products', ['id' => $product->id]);
        $this->assertDatabaseMissing('war_event_items', ['product_variant_id' => $variant->id]);
    }

    public function test_cleanup_dry_run_deletes_nothing(): void
    {
        $product = $this->makeProduct(null);
        $this->makeVariant($product);

        $this->artisan('products:cleanup-orphans --dry-run')
            ->expectsOutputToContain('AKAN DIHAPUS')
            ->assertSuccessful();

        $this->assertDatabaseHas('products', ['id' => $product->id]);
    }

    public function test_cleanup_ignores_categorized_products(): void
    {
        $category = Category::create(['name' => 'Atasan', 'slug' => 'atasan']);
        $product = $this->makeProduct($category);
        $this->makeVariant($product);

        $this->artisan('products:cleanup-orphans')
            ->expectsOutputToContain('Tidak ada produk tanpa kategori')
            ->assertSuccessful();

        $this->assertDatabaseHas('products', ['id' => $product->id]);
    }

    // ---- Seeder ----

    public function test_seeder_produces_clean_demo_data_and_is_idempotent(): void
    {
        $this->seed(DatabaseSeeder::class);

        $products = Product::with(['category', 'images', 'variants'])->get();
        $this->assertCount(5, $products);

        foreach ($products as $product) {
            $this->assertNotNull($product->category_id, "Produk {$product->slug} tanpa kategori");
            $this->assertGreaterThanOrEqual(1, $product->images->count(), "Produk {$product->slug} tanpa gambar");
            $this->assertSame($product->images->first()->url, $product->thumbnail_url, "Thumbnail {$product->slug} tidak sinkron");
            $this->assertTrue($product->is_active);
            $this->assertGreaterThanOrEqual(1, $product->variants->count(), "Produk {$product->slug} tanpa varian");
        }

        // War events must reference valid, active, categorized products.
        $events = WarEvent::with('items.productVariant.product')->get();
        $this->assertCount(2, $events);
        foreach ($events as $event) {
            $this->assertGreaterThanOrEqual(1, $event->items->count());
            foreach ($event->items as $item) {
                $this->assertNotNull($item->productVariant->product->category_id);
                $this->assertTrue($item->productVariant->product->is_active);
            }
        }

        // Re-running must not duplicate demo data.
        $this->seed(DatabaseSeeder::class);
        $this->assertSame(5, Product::count());
        $this->assertSame(2, WarEvent::count());
        $this->assertSame(3, User::whereIn('email', ['owner@wardrop.test', 'admin@wardrop.test', 'buyer@wardrop.test'])->count());
    }

    public function test_seeder_repairs_orphaned_demo_product(): void
    {
        $this->seed(DatabaseSeeder::class);

        // Simulate the audit #2 gap: category deleted -> product orphaned.
        $product = Product::where('slug', 'wardrop-heavy-hoodie')->firstOrFail();
        $product->update(['category_id' => null, 'thumbnail_url' => null]);
        $product->images()->delete();

        $this->seed(DatabaseSeeder::class);

        $fresh = $product->fresh(['images']);
        $this->assertNotNull($fresh->category_id);
        $this->assertGreaterThanOrEqual(1, $fresh->images->count());
        $this->assertSame($fresh->images->first()->url, $fresh->thumbnail_url);
    }
}
