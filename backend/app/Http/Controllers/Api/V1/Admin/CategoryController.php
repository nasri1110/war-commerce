<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class CategoryController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    /**
     * Daftar kategori untuk dropdown form produk dan tab kelola
     * kategori. Bentuk respons sama seperti endpoint lama
     * (ProductController@categories): array terurut nama, ditambah
     * products_count (produk aktif) secara aditif.
     */
    public function index(): JsonResponse
    {
        $categories = Category::query()
            ->withCount(['products' => fn ($q) => $q->where('is_active', true)])
            ->orderBy('name')
            ->get();

        return $this->success($categories);
    }

    /**
     * Detail satu kategori untuk halaman edit terpisah
     * (/admin/categories/{id}/edit), termasuk products_count yang sama
     * seperti daftar.
     */
    public function show(int $id): JsonResponse
    {
        $category = Category::query()
            ->withCount(['products' => fn ($q) => $q->where('is_active', true)])
            ->findOrFail($id);

        return $this->success($category);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
            'slug' => ['nullable', 'string', 'max:120', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
        ]);

        $name = trim($validated['name']);
        $this->assertNameAvailable($name);

        // Pemeriksaan ketersediaan slug di atas adalah check-then-insert:
        // dua request bersamaan bisa sama-sama lolos pemeriksaan lalu
        // bertabrakan di unique index slug. Tabrakan itu harus menjadi
        // 422 yang bersih (atau slug otomatis berikutnya), bukan 500.
        if (! empty($validated['slug'])) {
            $slug = $this->assertSlugAvailable($validated['slug']);

            try {
                $category = Category::create([
                    'name' => $name,
                    'slug' => $slug,
                ]);
            } catch (QueryException $e) {
                if ($this->isUniqueViolation($e)) {
                    throw new ApiException("Slug \"{$slug}\" sudah digunakan kategori lain.", 'CATEGORY_DUPLICATE', 422);
                }

                throw $e;
            }
        } else {
            $category = null;
            for ($attempt = 0; $attempt < 5; $attempt++) {
                try {
                    $category = Category::create([
                        'name' => $name,
                        'slug' => $this->uniqueSlugFromName($name),
                    ]);
                    break;
                } catch (QueryException $e) {
                    if (! $this->isUniqueViolation($e)) {
                        throw $e;
                    }
                    // Slug hasil generate baru saja diambil request lain;
                    // coba lagi dengan akhiran berikutnya.
                }
            }

            if ($category === null) {
                throw new ApiException('Slug kategori bentrok dengan request lain. Silakan coba lagi.', 'CATEGORY_DUPLICATE', 422);
            }
        }

        $this->audit->record($request->user(), 'category.created', Category::class, $category->id, null, $category->toArray());

        return $this->created($category->loadCount(['products' => fn ($q) => $q->where('is_active', true)]), 'Kategori berhasil dibuat.');
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $category = Category::query()->findOrFail($id);

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'slug' => ['sometimes', 'nullable', 'string', 'max:120', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
        ]);

        $oldSnapshot = $category->toArray();
        $attributes = [];

        if (isset($validated['name'])) {
            $name = trim($validated['name']);
            $this->assertNameAvailable($name, $category->id);
            $attributes['name'] = $name;
        }

        // Slug hanya berubah bila dikirim eksplisit: slug dipakai di
        // URL katalog publik, jadi mengganti nama tidak boleh diam-diam
        // mengubah slug dan memutus tautan yang sudah tersebar.
        if (! empty($validated['slug'])) {
            $attributes['slug'] = $this->assertSlugAvailable($validated['slug'], $category->id);
        }

        try {
            $category->update($attributes);
        } catch (QueryException $e) {
            // Race yang sama seperti store(): slug yang baru saja
            // dinyatakan tersedia bisa diambil request lain sebelum
            // UPDATE ini jalan.
            if ($this->isUniqueViolation($e)) {
                throw new ApiException('Slug sudah digunakan kategori lain.', 'CATEGORY_DUPLICATE', 422);
            }

            throw $e;
        }

        $fresh = $category->fresh()->loadCount(['products' => fn ($q) => $q->where('is_active', true)]);
        $this->audit->record($request->user(), 'category.updated', Category::class, $category->id, $oldSnapshot, $fresh->toArray());

        return $this->success($fresh, 'Kategori diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $category = Category::query()->findOrFail($id);

        // FK products.category_id adalah nullOnDelete, jadi database
        // tidak akan menolak penghapusan — aturan "kategori terpakai
        // tidak boleh dihapus" harus ditegakkan di sini. Yang dihitung
        // adalah produk aktif: produk nonaktif sudah keluar dari
        // katalog dan akan terlepas kategorinya (null) oleh FK.
        $activeProducts = $category->products()->where('is_active', true)->count();

        if ($activeProducts > 0) {
            throw new ApiException(
                "Kategori \"{$category->name}\" masih dipakai oleh {$activeProducts} produk aktif. Pindahkan atau nonaktifkan produk tersebut terlebih dahulu.",
                'CATEGORY_IN_USE',
                422,
            );
        }

        $oldSnapshot = $category->toArray();
        $category->delete();

        $this->audit->record($request->user(), 'category.deleted', Category::class, $id, $oldSnapshot, null);

        return $this->success(null, 'Kategori dihapus.');
    }

    /**
     * Nama kategori harus unik tanpa peduli kapitalisasi. Rule
     * `unique` bawaan bersifat case-sensitive di PostgreSQL/SQLite,
     * jadi dicek manual dengan LOWER() seperti pola pencarian produk.
     */
    private function assertNameAvailable(string $name, ?int $ignoreId = null): void
    {
        $exists = Category::query()
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
            ->when($ignoreId !== null, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->exists();

        if ($exists) {
            throw new ApiException("Nama kategori \"{$name}\" sudah digunakan.", 'CATEGORY_DUPLICATE', 422);
        }
    }

    private function assertSlugAvailable(string $slug, ?int $ignoreId = null): string
    {
        $exists = Category::query()
            ->where('slug', $slug)
            ->when($ignoreId !== null, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->exists();

        if ($exists) {
            throw new ApiException("Slug \"{$slug}\" sudah digunakan kategori lain.", 'CATEGORY_DUPLICATE', 422);
        }

        return $slug;
    }

    /**
     * Pelanggaran unique index: SQLSTATE 23000 (SQLite/MySQL) atau
     * 23505 (PostgreSQL unique_violation).
     */
    private function isUniqueViolation(QueryException $e): bool
    {
        return in_array((string) $e->getCode(), ['23000', '23505'], true);
    }

    /**
     * Slug otomatis dari nama; bila bentrok dengan slug yang sudah
     * ada, tambahkan akhiran angka (-2, -3, ...) sampai unik.
     */
    private function uniqueSlugFromName(string $name): string
    {
        $base = Str::slug($name);
        if ($base === '') {
            $base = 'kategori';
        }

        $slug = $base;
        $suffix = 2;
        while (Category::query()->where('slug', $slug)->exists()) {
            $slug = "{$base}-{$suffix}";
            $suffix++;
        }

        return $slug;
    }
}
