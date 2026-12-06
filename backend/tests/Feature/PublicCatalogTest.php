<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class PublicCatalogTest extends TestCase
{
    use RefreshDatabase;

    private function makeProduct(
        Category $category,
        string $name,
        string $sku,
        int $price = 150000,
        bool $isActive = true,
    ): Product {
        $product = Product::create([
            'category_id' => $category->id,
            'name' => $name,
            'slug' => Str::slug($name).'-'.strtolower(Str::random(6)),
            'description' => 'Deskripsi produk uji katalog publik.',
            'thumbnail_url' => 'https://example.com/gambar.jpg',
            'is_active' => $isActive,
        ]);

        $product->variants()->create([
            'sku' => strtoupper($sku),
            'name' => 'Default',
            'price' => $price,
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
            $this->makeProduct($category, "Produk Publik {$i}", "PUB-{$i}");
        }

        return $category;
    }

    public function test_public_list_returns_pagination_meta_and_defaults_to_12(): void
    {
        $this->seedProducts(20);

        $response = $this->getJson('/api/v1/products');

        $response->assertOk()
            ->assertJsonPath('meta.pagination.per_page', 12)
            ->assertJsonPath('meta.pagination.total', 20)
            ->assertJsonPath('meta.pagination.current_page', 1)
            ->assertJsonPath('meta.pagination.last_page', 2);

        $this->assertCount(12, $response->json('data.data'));
    }

    public function test_public_list_respects_per_page_for_landing_showcase(): void
    {
        $this->seedProducts(20);

        $response = $this->getJson('/api/v1/products?per_page=8');

        $response->assertOk()
            ->assertJsonPath('meta.pagination.per_page', 8)
            ->assertJsonPath('meta.pagination.total', 20);

        $this->assertCount(8, $response->json('data.data'));
    }

    public function test_public_list_second_page_returns_next_items(): void
    {
        $this->seedProducts(15);

        $page1 = $this->getJson('/api/v1/products?per_page=12&page=1');
        $page2 = $this->getJson('/api/v1/products?per_page=12&page=2');

        $page2->assertOk()->assertJsonPath('meta.pagination.current_page', 2);

        $ids1 = collect($page1->json('data.data'))->pluck('id');
        $ids2 = collect($page2->json('data.data'))->pluck('id');

        $this->assertCount(3, $ids2);
        $this->assertTrue($ids1->intersect($ids2)->isEmpty());
    }

    public function test_public_list_hides_inactive_products(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Produk Aktif', 'AKTIF-1');
        $this->makeProduct($category, 'Produk Nonaktif', 'NONAKTIF-1', isActive: false);

        $response = $this->getJson('/api/v1/products');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Produk Aktif', $response->json('data.data.0.name'));
    }

    public function test_public_list_filters_by_category_slug(): void
    {
        $outer = Category::create(['name' => 'Outerwear', 'slug' => 'outerwear']);
        $basic = Category::create(['name' => 'Basic Tee', 'slug' => 'basic-tee']);
        $this->makeProduct($outer, 'Parka Gunung', 'PARKA-1');
        $this->makeProduct($outer, 'Windbreaker', 'WIND-1');
        $this->makeProduct($basic, 'Kaos Harian', 'KAOS-1');

        $response = $this->getJson('/api/v1/products?category=outerwear');

        $response->assertOk()->assertJsonPath('meta.pagination.total', 2);
        $this->assertSame(
            ['Parka Gunung', 'Windbreaker'],
            collect($response->json('data.data'))->pluck('name')->sort()->values()->all(),
        );
    }

    public function test_public_search_matches_name_sku_and_category(): void
    {
        $outer = Category::create(['name' => 'Outerwear', 'slug' => 'outerwear']);
        $basic = Category::create(['name' => 'Basic Tee', 'slug' => 'basic-tee']);
        $this->makeProduct($outer, 'Hoodie Midnight', 'WD-HOODIE-1');
        $this->makeProduct($basic, 'Kaos Polos', 'WD-KAOS-1');

        $byName = $this->getJson('/api/v1/products?q=midnight');
        $byName->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Hoodie Midnight', $byName->json('data.data.0.name'));

        // SKU tersimpan huruf besar; kata kunci huruf kecil tetap cocok,
        // dan parameter `search` diterima sebagai alias `q`.
        $bySku = $this->getJson('/api/v1/products?search=kaos-1');
        $bySku->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Kaos Polos', $bySku->json('data.data.0.name'));

        $byCategory = $this->getJson('/api/v1/products?q=outer');
        $byCategory->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Hoodie Midnight', $byCategory->json('data.data.0.name'));
    }

    public function test_public_search_wildcards_are_literal(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Diskon 50% Spesial', 'DISKON-1');
        $this->makeProduct($category, 'Kaos Polos', 'KAOS-2');

        $response = $this->getJson('/api/v1/products?q='.urlencode('%'));

        $response->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertSame('Diskon 50% Spesial', $response->json('data.data.0.name'));
    }

    public function test_public_sort_by_cheapest_active_variant_price(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);

        $expensive = $this->makeProduct($category, 'Produk Mahal', 'MAHAL-1', price: 200000);
        $expensive->variants()->create([
            'sku' => 'MAHAL-2',
            'name' => 'Premium',
            'price' => 300000,
            'weight_gram' => 500,
            'stock_regular' => 5,
            'is_active' => true,
        ]);

        $this->makeProduct($category, 'Produk Murah', 'MURAH-1', price: 100000);

        $middle = $this->makeProduct($category, 'Produk Tengah', 'TENGAH-1', price: 150000);
        // Varian nonaktif yang lebih murah tidak boleh ikut menentukan urutan.
        $middle->variants()->create([
            'sku' => 'TENGAH-2',
            'name' => 'Arsip',
            'price' => 10000,
            'weight_gram' => 500,
            'stock_regular' => 5,
            'is_active' => false,
        ]);

        $asc = $this->getJson('/api/v1/products?sort=price_asc');
        $asc->assertOk();
        $this->assertSame(
            ['Produk Murah', 'Produk Tengah', 'Produk Mahal'],
            collect($asc->json('data.data'))->pluck('name')->all(),
        );

        $desc = $this->getJson('/api/v1/products?sort=price_desc');
        $desc->assertOk();
        $this->assertSame(
            ['Produk Mahal', 'Produk Tengah', 'Produk Murah'],
            collect($desc->json('data.data'))->pluck('name')->all(),
        );
    }

    public function test_public_sort_newest_is_default_and_explicit(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, 'Produk Lama', 'LAMA-1');
        $this->makeProduct($category, 'Produk Baru', 'BARU-1');

        $default = $this->getJson('/api/v1/products');
        $default->assertOk();
        $this->assertSame('Produk Baru', $default->json('data.data.0.name'));

        $explicit = $this->getJson('/api/v1/products?sort=newest');
        $explicit->assertOk();
        $this->assertSame('Produk Baru', $explicit->json('data.data.0.name'));
    }

    public function test_public_list_rejects_invalid_sort_and_per_page(): void
    {
        $this->getJson('/api/v1/products?sort=termurah')->assertStatus(422);
        $this->getJson('/api/v1/products?per_page=4')->assertStatus(422);
        $this->getJson('/api/v1/products?per_page=101')->assertStatus(422);
        $this->getJson('/api/v1/products?per_page=abc')->assertStatus(422);
    }

    public function test_public_categories_only_include_categories_with_active_products(): void
    {
        $outer = Category::create(['name' => 'Outerwear', 'slug' => 'outerwear']);
        $empty = Category::create(['name' => 'Kosong', 'slug' => 'kosong']);
        $inactiveOnly = Category::create(['name' => 'Arsip', 'slug' => 'arsip']);

        $this->makeProduct($outer, 'Parka Gunung', 'PARKA-1');
        $this->makeProduct($outer, 'Windbreaker', 'WIND-1');
        $this->makeProduct($outer, 'Produk Arsip', 'ARSIP-1', isActive: false);
        $this->makeProduct($inactiveOnly, 'Produk Mati', 'MATI-1', isActive: false);

        $response = $this->getJson('/api/v1/categories');

        $response->assertOk();
        $categories = collect($response->json('data'));

        $this->assertCount(1, $categories);
        $this->assertSame('outerwear', $categories->first()['slug']);
        // Hanya produk aktif yang dihitung.
        $this->assertSame(2, $categories->first()['products_count']);
    }
}
