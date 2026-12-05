<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Regression tests for the second backend audit (2026-12-05):
 * unique-index races, URL scheme/length contract, gallery caps,
 * portable case-insensitive search, partial-update guards.
 */
class BackendAudit2RegressionTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => UserRole::Admin]);
    }

    private function productPayload(Category $category, array $overrides = []): array
    {
        return array_merge([
            'category_id' => $category->id,
            'name' => 'Hoodie Audit Dua',
            'description' => 'Deskripsi produk audit kedua yang panjang.',
            'images' => ['https://example.com/a.jpg'],
            'variants' => [[
                'sku' => 'AUD2-1', 'name' => 'Default', 'price' => 150000,
                'weight_gram' => 500, 'stock_regular' => 10,
            ]],
        ], $overrides);
    }

    public function test_category_manual_slug_race_is_422_not_500(): void
    {
        // Simulate a concurrent request taking the slug after
        // assertSlugAvailable() ran but before our INSERT.
        $done = false;
        Category::creating(function (Category $c) use (&$done): void {
            if (! $done && $c->slug === 'race-slug') {
                $done = true;
                DB::table('categories')->insert([
                    'name' => 'Pemenang Race', 'slug' => 'race-slug',
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Race Cat', 'slug' => 'race-slug'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_DUPLICATE');
    }

    public function test_category_auto_slug_race_retries_with_suffix(): void
    {
        $done = false;
        Category::creating(function (Category $c) use (&$done): void {
            if (! $done && $c->slug === 'race-cat') {
                $done = true;
                DB::table('categories')->insert([
                    'name' => 'Pemenang Race', 'slug' => 'race-cat',
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Race Cat'])
            ->assertCreated()
            ->assertJsonPath('data.slug', 'race-cat-2');
    }

    public function test_category_update_slug_race_is_422_not_500(): void
    {
        $category = Category::create(['name' => 'Target', 'slug' => 'target']);

        $done = false;
        Category::updating(function (Category $c) use (&$done): void {
            if (! $done && $c->slug === 'race-target') {
                $done = true;
                DB::table('categories')->insert([
                    'name' => 'Pemenang Race', 'slug' => 'race-target',
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/categories/{$category->id}", ['slug' => 'race-target'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_DUPLICATE');

        $this->assertSame('target', $category->fresh()->slug);
    }

    public function test_product_store_sku_race_is_422_not_500_and_rolls_back(): void
    {
        $category = Category::create(['name' => 'Cat', 'slug' => 'cat']);
        $other = Product::create(['name' => 'Other', 'slug' => 'other-aud2', 'is_active' => true]);

        $done = false;
        ProductVariant::creating(function (ProductVariant $v) use (&$done, $other): void {
            if (! $done && $v->sku === 'RACE-SKU') {
                $done = true;
                DB::table('product_variants')->insert([
                    'product_id' => $other->id, 'sku' => 'RACE-SKU', 'name' => 'X',
                    'price' => 100000, 'weight_gram' => 500, 'stock_regular' => 1,
                    'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/products', $this->productPayload($category, [
                'variants' => [[
                    'sku' => 'race-sku', 'name' => 'D', 'price' => 150000,
                    'weight_gram' => 500, 'stock_regular' => 10,
                ]],
            ]))
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'SKU_DUPLICATE');

        // Transaction rolled back: only the pre-existing product remains.
        $this->assertSame(1, Product::query()->count());
    }

    public function test_product_images_reject_non_http_schemes(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Cat', 'slug' => 'cat']);

        foreach (['ftp://example.com/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,iVBORw0KGgo=', 'file:///etc/passwd'] as $i => $url) {
            $this->actingAs($admin)
                ->postJson('/api/v1/admin/products', $this->productPayload($category, [
                    'images' => [$url],
                    'variants' => [[
                        'sku' => 'SCHEME-'.$i, 'name' => 'D', 'price' => 150000,
                        'weight_gram' => 500, 'stock_regular' => 10,
                    ]],
                ]))
                ->assertStatus(422);
        }

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/products', $this->productPayload($category, [
                'images' => ['http://example.com/a.jpg'],
            ]))
            ->assertStatus(201);
    }

    public function test_product_gallery_is_capped_at_twenty_images(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Cat', 'slug' => 'cat']);

        $twentyOne = array_map(fn ($i) => "https://example.com/{$i}.jpg", range(1, 21));
        $this->actingAs($admin)
            ->postJson('/api/v1/admin/products', $this->productPayload($category, ['images' => $twentyOne]))
            ->assertStatus(422);

        $twenty = array_map(fn ($i) => "https://example.com/{$i}.jpg", range(1, 20));
        $this->actingAs($admin)
            ->postJson('/api/v1/admin/products', $this->productPayload($category, ['images' => $twenty]))
            ->assertStatus(201)
            ->assertJsonCount(20, 'data.images');
    }

    public function test_product_accepts_image_url_up_to_500_chars(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Cat', 'slug' => 'cat']);

        // 324 chars: beyond the old varchar(255) thumbnail column,
        // within the validated 500-char contract (migration widens
        // products.thumbnail_url / war_events.banner_url to 500).
        $longUrl = 'https://example.com/'.str_repeat('a', 300).'.jpg';

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/products', $this->productPayload($category, ['images' => [$longUrl]]))
            ->assertStatus(201)
            ->assertJsonPath('data.thumbnail_url', $longUrl);
    }

    public function test_upload_rejects_php_content_disguised_as_jpg_by_real_mime(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $path = tempnam(sys_get_temp_dir(), 'aud2');
        file_put_contents($path, '<?php system($_GET["c"]); ?>');
        // mimeType null: Symfony guesses from file contents, like a
        // real browser upload (UploadedFile::fake() would lie here).
        $file = new UploadedFile($path, 'shell.jpg', null, null, true);

        $this->actingAs($admin)
            ->post('/api/v1/admin/products/upload-image', ['image' => $file])
            ->assertStatus(422);

        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_partial_update_cannot_empty_required_fields(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Cat', 'slug' => 'cat']);
        $created = $this->actingAs($admin)
            ->postJson('/api/v1/admin/products', $this->productPayload($category))
            ->assertStatus(201);
        $id = $created->json('data.id');

        foreach ([
            ['images' => null],
            ['images' => []],
            ['images' => [null]],
            ['category_id' => null],
            ['name' => ''],
            ['name' => null],
            ['description' => ''],
            ['description' => 'pendek'],
        ] as $body) {
            $this->actingAs($admin)->putJson("/api/v1/admin/products/{$id}", $body)->assertStatus(422);
        }

        // A lone thumbnail_url=null must not clear the gallery.
        $this->actingAs($admin)
            ->putJson("/api/v1/admin/products/{$id}", ['thumbnail_url' => null])
            ->assertStatus(200)
            ->assertJsonPath('data.thumbnail_url', 'https://example.com/a.jpg')
            ->assertJsonCount(1, 'data.images');
    }

    public function test_legacy_product_without_images_or_category_stays_editable(): void
    {
        $legacy = Product::create(['name' => 'Legacy', 'slug' => 'legacy-aud2', 'is_active' => false]);
        $legacy->variants()->create([
            'sku' => 'LEG-AUD2', 'name' => 'D', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/products/{$legacy->id}", ['name' => 'Legacy Renamed'])
            ->assertStatus(200)
            ->assertJsonPath('data.name', 'Legacy Renamed')
            ->assertJsonCount(0, 'data.images');
    }

    public function test_catalog_and_user_search_are_case_insensitive(): void
    {
        $product = Product::create(['name' => 'Hoodie Midnight', 'slug' => 'hoodie-midnight-aud2', 'is_active' => true]);
        $product->variants()->create([
            'sku' => 'HM-AUD2', 'name' => 'L', 'price' => 100000,
            'weight_gram' => 500, 'stock_regular' => 5, 'is_active' => true,
        ]);

        $this->getJson('/api/v1/products?q=midnight')
            ->assertStatus(200)
            ->assertJsonPath('data.total', 1);

        $buyer = User::factory()->create(['name' => 'Budi Santoso', 'role' => UserRole::User]);
        $response = $this->actingAs($this->admin())->getJson('/api/v1/admin/users?q=budi');
        $response->assertStatus(200);
        $this->assertTrue(collect($response->json('data.data'))->contains('id', $buyer->id));
    }

    public function test_pagination_rejects_non_integer_per_page_but_tolerates_bad_page(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=5.5')->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page=-3')->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?per_page[]=5')->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?page=abc')->assertStatus(200);
        $this->actingAs($admin)->getJson('/api/v1/admin/products?page=-1')->assertStatus(200);
    }

    public function test_webhook_expire_after_settlement_does_not_cancel_paid_order(): void
    {
        $buyer = User::factory()->create();
        $address = $buyer->addresses()->create([
            'label' => 'Rumah', 'recipient_name' => $buyer->name, 'phone' => $buyer->phone,
            'province' => 'DKI Jakarta', 'city' => 'Jakarta Selatan', 'district' => 'Setiabudi',
            'postal_code' => '12910', 'full_address' => 'Jl. Sudirman No. 1', 'is_default' => true,
        ]);
        $product = Product::create(['name' => 'WH Hoodie', 'slug' => 'wh-hoodie-aud2', 'is_active' => true]);
        $variant = $product->variants()->create([
            'sku' => 'WH-AUD2', 'name' => 'L', 'price' => 200000,
            'weight_gram' => 600, 'stock_regular' => 10, 'is_active' => true,
        ]);

        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id, 'qty' => 1,
        ])->assertStatus(201);

        $order = $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id, 'payment_method' => 'qris',
            'courier_code' => 'jne', 'courier_service' => 'REG',
        ])->assertStatus(201)->json('data');

        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $order['order_number'], 'transaction_status' => 'settlement',
            'fraud_status' => 'accept',
            'gross_amount' => number_format($order['total_amount'], 2, '.', ''),
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);

        $this->postJson('/api/v1/webhooks/midtrans', [
            'order_id' => $order['order_number'], 'transaction_status' => 'expire',
        ])->assertStatus(200)->assertJsonPath('data.status', OrderStatus::Paid->value);

        $this->assertSame(OrderStatus::Paid, Order::query()->where('order_number', $order['order_number'])->firstOrFail()->status);
        $this->assertSame(9, $variant->fresh()->stock_regular);
    }
}
