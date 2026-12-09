<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CategoryCrudTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => UserRole::Admin]);
    }

    private function makeProduct(Category $category, bool $active = true): Product
    {
        return Product::create([
            'category_id' => $category->id,
            'name' => 'Produk Uji Kategori',
            'slug' => 'produk-uji-'.strtolower(Str::random(6)),
            'description' => 'Deskripsi produk uji kategori.',
            'thumbnail_url' => 'https://example.com/gambar.jpg',
            'is_active' => $active,
        ]);
    }

    public function test_admin_can_create_category_with_auto_slug(): void
    {
        $response = $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Sepatu Lari']);

        $response->assertCreated()
            ->assertJsonPath('data.name', 'Sepatu Lari')
            ->assertJsonPath('data.slug', 'sepatu-lari')
            ->assertJsonPath('data.products_count', 0);

        $this->assertDatabaseHas('categories', ['name' => 'Sepatu Lari', 'slug' => 'sepatu-lari']);
    }

    public function test_admin_can_create_category_with_manual_slug(): void
    {
        $response = $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Aksesoris', 'slug' => 'aksesoris-keren']);

        $response->assertCreated()->assertJsonPath('data.slug', 'aksesoris-keren');
    }

    public function test_create_category_rejects_invalid_slug_format(): void
    {
        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Tas', 'slug' => 'Tas Bagus!'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('slug');
    }

    public function test_create_category_rejects_duplicate_name_case_insensitively(): void
    {
        Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'STREETWEAR'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_DUPLICATE');
    }

    public function test_create_category_rejects_duplicate_manual_slug(): void
    {
        Category::create(['name' => 'Sneakers', 'slug' => 'sneakers']);

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Sepatu', 'slug' => 'sneakers'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_DUPLICATE');
    }

    public function test_auto_slug_gets_suffix_when_taken(): void
    {
        Category::create(['name' => 'Lainnya', 'slug' => 'sepatu-lari']);

        $response = $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', ['name' => 'Sepatu Lari']);

        $response->assertCreated()->assertJsonPath('data.slug', 'sepatu-lari-2');
    }

    public function test_create_category_requires_name(): void
    {
        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/categories', [])
            ->assertStatus(422)
            ->assertJsonValidationErrors('name');
    }

    public function test_category_list_includes_active_products_count(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, active: true);
        $this->makeProduct($category, active: true);
        $this->makeProduct($category, active: false);

        $response = $this->actingAs($this->admin())->getJson('/api/v1/admin/categories');

        $response->assertOk();
        $row = collect($response->json('data'))->firstWhere('id', $category->id);
        $this->assertSame(2, $row['products_count']);
    }

    public function test_admin_can_show_category_detail_with_active_products_count(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, active: true);
        $this->makeProduct($category, active: false);

        $this->actingAs($this->admin())
            ->getJson("/api/v1/admin/categories/{$category->id}")
            ->assertOk()
            ->assertJsonPath('data.id', $category->id)
            ->assertJsonPath('data.name', 'Pakaian')
            ->assertJsonPath('data.slug', 'pakaian')
            ->assertJsonPath('data.products_count', 1);
    }

    public function test_admin_can_update_category_name_without_changing_slug(): void
    {
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $response = $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/categories/{$category->id}", ['name' => 'Streetwear Drop']);

        $response->assertOk()
            ->assertJsonPath('data.name', 'Streetwear Drop')
            ->assertJsonPath('data.slug', 'streetwear');
    }

    public function test_admin_can_update_category_slug_explicitly(): void
    {
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);

        $response = $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/categories/{$category->id}", ['slug' => 'streetwear-drop']);

        $response->assertOk()->assertJsonPath('data.slug', 'streetwear-drop');
    }

    public function test_update_category_rejects_duplicate_name_of_another_category(): void
    {
        Category::create(['name' => 'Sneakers', 'slug' => 'sneakers']);
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel']);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/categories/{$category->id}", ['name' => 'sneakers'])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_DUPLICATE');
    }

    public function test_update_category_allows_keeping_own_name_and_slug(): void
    {
        $category = Category::create(['name' => 'Sneakers', 'slug' => 'sneakers']);

        $this->actingAs($this->admin())
            ->putJson("/api/v1/admin/categories/{$category->id}", ['name' => 'Sneakers', 'slug' => 'sneakers'])
            ->assertOk();
    }

    public function test_admin_can_delete_empty_category(): void
    {
        $category = Category::create(['name' => 'Kosong', 'slug' => 'kosong']);

        $this->actingAs($this->admin())
            ->deleteJson("/api/v1/admin/categories/{$category->id}")
            ->assertOk();

        $this->assertDatabaseMissing('categories', ['id' => $category->id]);
    }

    public function test_delete_category_with_active_products_is_rejected_with_count(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $this->makeProduct($category, active: true);
        $this->makeProduct($category, active: true);

        $response = $this->actingAs($this->admin())
            ->deleteJson("/api/v1/admin/categories/{$category->id}");

        $response->assertStatus(422)
            ->assertJsonPath('error_code', 'CATEGORY_IN_USE');
        $this->assertStringContainsString('2 produk aktif', $response->json('message'));
        $this->assertDatabaseHas('categories', ['id' => $category->id]);
    }

    public function test_delete_category_with_only_inactive_products_succeeds(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $product = $this->makeProduct($category, active: false);

        $this->actingAs($this->admin())
            ->deleteJson("/api/v1/admin/categories/{$category->id}")
            ->assertOk();

        $this->assertDatabaseMissing('categories', ['id' => $category->id]);
        // FK nullOnDelete: produk nonaktif terlepas dari kategorinya.
        $this->assertNull($product->fresh()->category_id);
    }

    public function test_guest_and_buyer_cannot_manage_categories(): void
    {
        $category = Category::create(['name' => 'Pakaian', 'slug' => 'pakaian']);
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $this->getJson("/api/v1/admin/categories/{$category->id}")->assertStatus(401);
        $this->postJson('/api/v1/admin/categories', ['name' => 'Baru'])->assertStatus(401);
        $this->actingAs($buyer)->getJson("/api/v1/admin/categories/{$category->id}")->assertStatus(403);
        $this->actingAs($buyer)->postJson('/api/v1/admin/categories', ['name' => 'Baru'])->assertStatus(403);
        $this->actingAs($buyer)->putJson("/api/v1/admin/categories/{$category->id}", ['name' => 'Ubah'])->assertStatus(403);
        $this->actingAs($buyer)->deleteJson("/api/v1/admin/categories/{$category->id}")->assertStatus(403);
    }

    public function test_category_actions_are_audited(): void
    {
        $admin = $this->admin();

        $created = $this->actingAs($admin)
            ->postJson('/api/v1/admin/categories', ['name' => 'Audit Uji'])
            ->assertCreated();
        $id = $created->json('data.id');

        $this->actingAs($admin)->putJson("/api/v1/admin/categories/{$id}", ['name' => 'Audit Uji 2'])->assertOk();
        $this->actingAs($admin)->deleteJson("/api/v1/admin/categories/{$id}")->assertOk();

        $this->assertDatabaseHas('audit_logs', ['action' => 'category.created', 'subject_id' => (string) $id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'category.updated', 'subject_id' => (string) $id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'category.deleted', 'subject_id' => (string) $id]);
    }
}
