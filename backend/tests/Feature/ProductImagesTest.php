<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ProductImagesTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => UserRole::Admin]);
    }

    private function validProductPayload(Category $category, array $overrides = []): array
    {
        return array_merge([
            'category_id' => $category->id,
            'name' => 'Hoodie Uji Galeri',
            'description' => 'Deskripsi produk uji yang cukup panjang.',
            'images' => [
                'https://example.com/gambar-1.jpg',
                'https://example.com/gambar-2.jpg',
                'https://example.com/gambar-3.jpg',
            ],
            'variants' => [[
                'sku' => 'UJI-IMG-1',
                'name' => 'Default',
                'price' => 150000,
                'weight_gram' => 500,
                'stock_regular' => 10,
            ]],
        ], $overrides);
    }

    public function test_admin_can_upload_product_image(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $response = $this->actingAs($admin)->post('/api/v1/admin/products/upload-image', [
            'image' => UploadedFile::fake()->image('produk.jpg', 800, 800),
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('success', true)
            ->assertJsonStructure(['data' => ['path', 'url']]);

        $path = $response->json('data.path');
        $this->assertStringStartsWith('products/', $path);
        Storage::disk('public')->assertExists($path);
        $this->assertStringEndsWith($path, $response->json('data.url'));
    }

    public function test_upload_rejects_non_image_file(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $this->actingAs($admin)->post('/api/v1/admin/products/upload-image', [
            'image' => UploadedFile::fake()->create('dokumen.pdf', 100, 'application/pdf'),
        ])->assertStatus(422);

        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_upload_rejects_file_over_2mb(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $this->actingAs($admin)->post('/api/v1/admin/products/upload-image', [
            'image' => UploadedFile::fake()->image('besar.jpg')->size(3072),
        ])->assertStatus(422);
    }

    public function test_upload_requires_authentication_and_admin_role(): void
    {
        Storage::fake('public');

        $this->withHeaders(['Accept' => 'application/json'])
            ->post('/api/v1/admin/products/upload-image', [
                'image' => UploadedFile::fake()->image('produk.jpg'),
            ])->assertStatus(401);

        $buyer = User::factory()->create(['role' => UserRole::User]);
        $this->actingAs($buyer)->post('/api/v1/admin/products/upload-image', [
            'image' => UploadedFile::fake()->image('produk.jpg'),
        ])->assertStatus(403);
    }

    public function test_store_saves_gallery_in_order_and_thumbnail_is_first_image(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $response = $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category),
        );

        $response->assertStatus(201)
            ->assertJsonPath('data.thumbnail_url', 'https://example.com/gambar-1.jpg')
            ->assertJsonCount(3, 'data.images')
            ->assertJsonPath('data.images.0.url', 'https://example.com/gambar-1.jpg')
            ->assertJsonPath('data.images.1.url', 'https://example.com/gambar-2.jpg')
            ->assertJsonPath('data.images.2.url', 'https://example.com/gambar-3.jpg')
            ->assertJsonPath('data.images.0.sort_order', 0)
            ->assertJsonPath('data.images.2.sort_order', 2);
    }

    public function test_update_replaces_gallery_and_thumbnail_follows_first_image(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $created = $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category),
        )->assertStatus(201);

        $productId = $created->json('data.id');

        $this->actingAs($admin)->putJson("/api/v1/admin/products/{$productId}", [
            'images' => [
                'https://example.com/baru-1.jpg',
                'https://example.com/baru-2.jpg',
            ],
        ])->assertStatus(200)
            ->assertJsonPath('data.thumbnail_url', 'https://example.com/baru-1.jpg')
            ->assertJsonCount(2, 'data.images')
            ->assertJsonPath('data.images.1.url', 'https://example.com/baru-2.jpg');

        $this->assertSame(2, Product::findOrFail($productId)->images()->count());
    }

    public function test_store_requires_category_description_and_at_least_one_image(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category, ['category_id' => null]),
        )->assertStatus(422);

        $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category, ['description' => null]),
        )->assertStatus(422);

        $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category, ['images' => []]),
        )->assertStatus(422);

        $payload = $this->validProductPayload($category);
        unset($payload['images']);
        $this->actingAs($admin)->postJson('/api/v1/admin/products', $payload)
            ->assertStatus(422);
    }

    public function test_public_product_detail_includes_gallery(): void
    {
        $admin = $this->admin();
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $created = $this->actingAs($admin)->postJson(
            '/api/v1/admin/products',
            $this->validProductPayload($category),
        )->assertStatus(201);

        $slug = $created->json('data.slug');

        $this->getJson("/api/v1/products/{$slug}")
            ->assertStatus(200)
            ->assertJsonCount(3, 'data.images')
            ->assertJsonPath('data.images.0.url', 'https://example.com/gambar-1.jpg');
    }
}
