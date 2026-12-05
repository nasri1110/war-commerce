<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductPaginationSearchTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => UserRole::Admin]);
    }

    private function makeProduct(Category $category, string $name, string $sku): Product
    {
        $product = Product::create([
            'category_id' => $category->id,
            'name' => $name,
            'slug' => Str::slug($name).'-'.strtolower(Str::random(6)),
            'description' => 'Deskripsi produk uji pagination.',
            'thumbnail_url' => 'https://example.com/gambar.jpg',
            'is_active' => true,
        ]);

        $product->variants()->create([
            'sku' => strtoupper($sku),
            'name' => 'Default',
            'price' => 150000,
            'weight_gram' => 500,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        return $product;
    }

    private function seedProducts(int $count, ?Category $category = null): Category
    {
        $category ??= Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);

        for ($i = 1; $i <= $count; $i++) {
            $this->makeProduct($category, "Produk Uji {$i}", "UJI-{$i}");
        }

        return $category;
    }

    public function test_product_list_respects_per_page_and_returns_pagination_meta(): void
    {
        $this->seedProducts(20);

        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?per_page=5');

        $response->assertOk()
            ->assertJsonPath('meta.pagination.per_page', 5)
            ->assertJsonPath('meta.pagination.total', 20)
            ->assertJsonPath('meta.pagination.current_page', 1)
            ->assertJsonPath('meta.pagination.last_page', 4)
            ->assertJsonPath('meta.pagination.from', 1)
            ->assertJsonPath('meta.pagination.to', 5);

        $this->assertCount(5, $response->json('data.data'));
    }

    public function test_product_list_second_page_returns_next_items(): void
    {
        $this->seedProducts(20);
        $admin = $this->admin();

        $page1 = $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=5&page=1');
        $page2 = $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=5&page=2');

        $page2->assertOk()->assertJsonPath('meta.pagination.current_page', 2);

        $ids1 = collect($page1->json('data.data'))->pluck('id');
        $ids2 = collect($page2->json('data.data'))->pluck('id');

        $this->assertCount(5, $ids2);
        $this->assertTrue($ids1->intersect($ids2)->isEmpty());
    }

    public function test_product_list_defaults_to_15_per_page(): void
    {
        $this->seedProducts(20);

        $response = $this->actingAs($this->admin())->getJson('/api/v1/admin/products');

        $response->assertOk()
            ->assertJsonPath('meta.pagination.per_page', 15)
            ->assertJsonPath('meta.pagination.total', 20);

        $this->assertCount(15, $response->json('data.data'));
    }

    public function test_product_list_rejects_out_of_range_per_page(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=4')->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=101')->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=abc')->assertStatus(422);
    }

    public function test_search_finds_product_by_name_case_insensitively(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Hoodie Midnight Series', 'WD-HOODIE-1');
        $this->makeProduct($category, 'Kaos Polos Putih', 'WD-KAOS-1');

        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search=midnight');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Hoodie Midnight Series', $response->json('data.data.0.name'));
    }

    public function test_search_finds_product_by_variant_sku(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Jaket Denim', 'WD-JAKET-DNM');
        $this->makeProduct($category, 'Celana Cargo', 'WD-CELANA-CRG');

        // SKU tersimpan huruf besar; kata kunci huruf kecil tetap harus cocok.
        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search=jaket-dnm');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Jaket Denim', $response->json('data.data.0.name'));
    }

    public function test_search_finds_product_by_category_name(): void
    {
        $outer = Category::create(['name' => 'Outerwear', 'slug' => 'outerwear']);
        $basic = Category::create(['name' => 'Basic Tee', 'slug' => 'basic-tee']);
        $this->makeProduct($outer, 'Parka Gunung', 'WD-PARKA-1');
        $this->makeProduct($outer, 'Windbreaker', 'WD-WIND-1');
        $this->makeProduct($basic, 'Kaos Harian', 'WD-KAOS-2');

        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search=outer');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 2);
    }

    public function test_search_wildcards_are_literal_not_pattern(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Diskon 50% Spesial', 'WD-DISKON-1');
        $this->makeProduct($category, 'Kaos Polos', 'WD-KAOS-3');
        $this->makeProduct($category, 'Edisi_Underscore', 'WD-UNDER-1');

        $percent = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search='.urlencode('%'));
        $percent->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Diskon 50% Spesial', $percent->json('data.data.0.name'));

        $underscore = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search='.urlencode('_'));
        $underscore->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Edisi_Underscore', $underscore->json('data.data.0.name'));
    }

    public function test_search_total_in_meta_reflects_filtered_count(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        for ($i = 1; $i <= 17; $i++) {
            $this->makeProduct($category, "Produk Biasa {$i}", "BIASA-{$i}");
        }
        for ($i = 1; $i <= 3; $i++) {
            $this->makeProduct($category, "Hoodie Edisi {$i}", "HOODIE-{$i}");
        }

        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/products?search=hoodie');

        $response->assertOk()
            ->assertJsonPath('meta.pagination.total', 3)
            ->assertJsonPath('meta.pagination.last_page', 1);
    }

    public function test_search_combines_with_pagination(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        for ($i = 1; $i <= 8; $i++) {
            $this->makeProduct($category, "Sweater Rajut {$i}", "SWEATER-{$i}");
        }
        $this->makeProduct($category, 'Topi Baseball', 'TOPI-1');
        $admin = $this->admin();

        $page1 = $this->actingAs($admin)
            ->getJson('/api/v1/admin/products?search=sweater&per_page=5&page=1');
        $page1->assertOk()
            ->assertJsonPath('meta.pagination.total', 8)
            ->assertJsonPath('meta.pagination.last_page', 2);
        $this->assertCount(5, $page1->json('data.data'));

        $page2 = $this->actingAs($admin)
            ->getJson('/api/v1/admin/products?search=sweater&per_page=5&page=2');
        $page2->assertOk()->assertJsonPath('meta.pagination.current_page', 2);
        $this->assertCount(3, $page2->json('data.data'));
    }

    public function test_without_search_returns_all_products(): void
    {
        $this->seedProducts(7);

        $response = $this->actingAs($this->admin())->getJson('/api/v1/admin/products');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 7);
        $this->assertCount(7, $response->json('data.data'));
    }

    public function test_buyer_cannot_access_admin_product_list(): void
    {
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $this->actingAs($buyer)->getJson('/api/v1/admin/products')->assertStatus(403);
    }
}
