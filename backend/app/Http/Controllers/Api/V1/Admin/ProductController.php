<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Services\AuditLogService;
use App\Services\LowStockNotifier;
use App\Services\StoreSettingService;
use App\Traits\ApiResponse;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class ProductController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly AuditLogService $audit,
        private readonly StoreSettingService $settings,
        private readonly LowStockNotifier $lowStock,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);

        $perPage = $validated['per_page'] ?? 15;
        $search = trim((string) ($validated['search'] ?? ''));

        $query = Product::query()
            ->with(['category:id,name,slug', 'variants', 'images'])
            ->latest('id');

        if ($search !== '') {
            // Portable case-insensitive contains-match: LOWER() on both
            // sides works the same on SQLite (tests) and PostgreSQL
            // (prod). Wildcards in the keyword are escaped so a search
            // for "%" matches a literal percent sign, not everything.
            $pattern = '%'.mb_strtolower(addcslashes($search, '%_\\')).'%';
            $query->where(function ($q) use ($pattern): void {
                $q->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereHas('variants', fn ($v) => $v->whereRaw("LOWER(sku) LIKE ? ESCAPE '\\'", [$pattern]))
                    ->orWhereHas('category', fn ($c) => $c->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern]));
            });
        }

        return $this->paginated($query->paginate($perPage));
    }

    /**
     * Daftar varian produk aktif yang stok regulernya berada di/di bawah
     * ambang `low_stock_threshold`, terurut stok tersedikit dulu agar
     * yang paling mendesak tampil paling atas. Ambang ikut dikembalikan
     * di meta agar frontend dapat menandai varian menipis pada daftar
     * produk tanpa membaca pengaturan owner (endpoint owner-only).
     * Ambang 0 (peringatan nonaktif) berarti hanya varian stok 0 yang
     * terdaftar.
     */
    public function lowStock(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $threshold = (int) $this->settings->get('low_stock_threshold', 5);

        $query = ProductVariant::query()
            ->with(['product:id,name,slug,thumbnail_url,is_active'])
            ->where('is_active', true)
            ->where('stock_regular', '<=', $threshold)
            ->whereHas('product', fn ($q) => $q->where('is_active', true))
            ->orderBy('stock_regular')
            ->orderBy('id');

        return $this->paginated(
            $query->paginate($validated['per_page'] ?? 15),
            'OK',
            ['low_stock_threshold' => $threshold],
        );
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'category_id' => ['required', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:200'],
            'description' => ['required', 'string', 'min:10'],
            'images' => ['required', 'array', 'min:1', 'max:20'],
            'images.*' => ['required', 'url:http,https', 'max:500'],
            'thumbnail_url' => ['nullable', 'url:http,https', 'max:500'],
            'is_active' => ['sometimes', 'boolean'],
            'variants' => ['required', 'array', 'min:1', 'max:50'],
            'variants.*.sku' => ['required', 'string', 'max:80', 'unique:product_variants,sku'],
            'variants.*.name' => ['required', 'string', 'max:120'],
            'variants.*.price' => ['required', 'integer', 'min:1000'],
            'variants.*.weight_gram' => ['required', 'integer', 'min:1'],
            'variants.*.stock_regular' => ['required', 'integer', 'min:0'],
        ]);

        try {
            $product = DB::transaction(function () use ($validated, $request): Product {
                $slug = Str::slug($validated['name']).'-'.strtolower(Str::random(4));
                $product = Product::create([
                    'category_id' => $validated['category_id'],
                    'name' => $validated['name'],
                    'slug' => $slug,
                    'description' => $validated['description'],
                    // The first gallery image is the main image shown on
                    // catalog cards, so thumbnail_url mirrors it.
                    'thumbnail_url' => $validated['images'][0],
                    'is_active' => $validated['is_active'] ?? true,
                ]);

                $this->syncImages($product, $validated['images']);

                foreach ($validated['variants'] as $variantData) {
                    $this->assertSkuAvailable(strtoupper($variantData['sku']));
                    $product->variants()->create([
                        'sku' => strtoupper($variantData['sku']),
                        'name' => $variantData['name'],
                        'price' => $variantData['price'],
                        'weight_gram' => $variantData['weight_gram'],
                        'stock_regular' => $variantData['stock_regular'],
                        'is_active' => true,
                    ]);
                }

                $this->audit->record($request->user(), 'product.created', Product::class, $product->id, null, $product->load('variants')->toArray());

                return $product->load(['category', 'variants', 'images']);
            });
        } catch (QueryException $e) {
            $this->throwOnUniqueViolation($e);
        }

        return $this->created($product, 'Produk berhasil dibuat.');
    }

    public function show(int $id): JsonResponse
    {
        $product = Product::query()->with(['category', 'variants', 'images'])->findOrFail($id);

        return $this->success($product);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $product = Product::query()->with('variants')->findOrFail($id);

        // Partial updates stay partial (only sent keys change), but a
        // key that IS sent may not be emptied: category, description
        // and images are required product fields.
        $validated = $request->validate([
            'category_id' => ['sometimes', 'required', 'exists:categories,id'],
            'name' => ['sometimes', 'required', 'string', 'max:200'],
            'description' => ['sometimes', 'required', 'string', 'min:10'],
            'images' => ['sometimes', 'array', 'min:1', 'max:20'],
            'images.*' => ['required', 'url:http,https', 'max:500'],
            'thumbnail_url' => ['nullable', 'url:http,https', 'max:500'],
            'is_active' => ['sometimes', 'boolean'],
            'variants' => ['sometimes', 'array', 'min:1', 'max:50'],
            'variants.*.id' => ['nullable', 'integer'],
            'variants.*.sku' => ['required_with:variants', 'string', 'max:80'],
            'variants.*.name' => ['required_with:variants', 'string', 'max:120'],
            'variants.*.price' => ['required_with:variants', 'integer', 'min:1000'],
            'variants.*.weight_gram' => ['required_with:variants', 'integer', 'min:1'],
            'variants.*.stock_regular' => ['required_with:variants', 'integer', 'min:0'],
            'variants.*.is_active' => ['sometimes', 'boolean'],
        ]);

        // Activation guard: a product may only be switched on when it
        // has a category and at least one image — the same rules
        // store() enforces. Legacy orphaned products (category nulled
        // when their category was deleted) stay editable, but cannot
        // be re-activated until they are complete again. The check
        // uses the effective values after this update, so supplying
        // category/images in the same payload also passes.
        if (array_key_exists('is_active', $validated) && filter_var($validated['is_active'], FILTER_VALIDATE_BOOLEAN)) {
            $categoryId = $validated['category_id'] ?? $product->category_id;
            $hasImage = isset($validated['images'])
                || ! empty($validated['thumbnail_url'])
                || $product->images()->exists()
                || ! empty($product->thumbnail_url);

            if ($categoryId === null || ! $hasImage) {
                $missing = [];
                if ($categoryId === null) {
                    $missing[] = 'kategori';
                }
                if (! $hasImage) {
                    $missing[] = 'gambar produk';
                }

                throw new ApiException(
                    'Produk tidak dapat diaktifkan karena belum memiliki '.implode(' dan ', $missing).'. Lengkapi terlebih dahulu.',
                    'PRODUCT_NOT_ACTIVATABLE',
                    422,
                );
            }
        }

        $oldSnapshot = $product->toArray();

        // Varian lama yang stoknya diubah lewat edit ini; penanda stok
        // menipisnya dievaluasi ulang setelah transaksi commit (restock
        // ke atas ambang mengosongkan penanda, penurunan manual ke/di
        // bawah ambang memicu notifikasi). Varian yang baru dibuat lewat
        // edit tidak dievaluasi agar pembuatan varian tidak langsung
        // memicu peringatan.
        $stockChangedVariantIds = [];

        try {
            $updated = DB::transaction(function () use ($product, $validated, $oldSnapshot, $request, &$stockChangedVariantIds): Product {
                $attributes = collect($validated)->only(['category_id', 'name', 'description', 'is_active'])->toArray();

                // Gallery is the source of truth for images; thumbnail_url
                // always mirrors the first gallery image. A lone
                // thumbnail_url (legacy payload) becomes a one-image
                // gallery so the two never diverge.
                if (isset($validated['images'])) {
                    $this->syncImages($product, $validated['images']);
                    $attributes['thumbnail_url'] = $validated['images'][0];
                } elseif (! empty($validated['thumbnail_url'])) {
                    $this->syncImages($product, [$validated['thumbnail_url']]);
                    $attributes['thumbnail_url'] = $validated['thumbnail_url'];
                }

                $product->update($attributes);

                if (isset($validated['variants'])) {
                    foreach ($validated['variants'] as $vData) {
                        if (! empty($vData['id'])) {
                            $variant = ProductVariant::query()->where('product_id', $product->id)->findOrFail($vData['id']);
                            $this->assertSkuAvailable(strtoupper($vData['sku']), $variant->id);
                            $variant->update([
                                'sku' => strtoupper($vData['sku']),
                                'name' => $vData['name'],
                                'price' => $vData['price'],
                                'weight_gram' => $vData['weight_gram'],
                                'stock_regular' => $vData['stock_regular'],
                                'is_active' => $vData['is_active'] ?? $variant->is_active,
                            ]);
                            $stockChangedVariantIds[] = (int) $variant->id;
                        } else {
                            $this->assertSkuAvailable(strtoupper($vData['sku']));
                            $product->variants()->create([
                                'sku' => strtoupper($vData['sku']),
                                'name' => $vData['name'],
                                'price' => $vData['price'],
                                'weight_gram' => $vData['weight_gram'],
                                'stock_regular' => $vData['stock_regular'],
                                'is_active' => $vData['is_active'] ?? true,
                            ]);
                        }
                    }
                }

                $fresh = $product->fresh(['category', 'variants', 'images']);
                $this->audit->record($request->user(), 'product.updated', Product::class, $product->id, $oldSnapshot, $fresh->toArray());

                return $fresh;
            });
        } catch (QueryException $e) {
            $this->throwOnUniqueViolation($e);
        }

        if ($stockChangedVariantIds !== []) {
            $this->lowStock->checkVariants($stockChangedVariantIds);
        }

        return $this->success($updated, 'Produk diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $product = Product::query()->findOrFail($id);
        $product->update(['is_active' => false]);
        $this->audit->record($request->user(), 'product.deactivated', Product::class, $product->id, ['is_active' => true], ['is_active' => false]);

        return $this->success(null, 'Produk dinonaktifkan.');
    }

    /**
     * Upload a product image and return its public URL so the admin
     * form can store it in thumbnail_url. Kept separate from
     * store/update so their JSON contract stays unchanged.
     *
     * The `image`/`mimes` rules inspect the file contents (not just
     * the client-supplied extension), and store() generates a random
     * filename under storage/app/public/products, which is served as
     * static files only — never executed.
     */
    public function uploadImage(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'image' => ['required', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $path = $validated['image']->store('products', 'public');

        // Disk public dikonfigurasi throw=false, jadi kegagalan tulis
        // (mis. disk penuh) kembali sebagai false, bukan exception.
        // Tanpa guard ini respons akan membawa path false / meledak
        // saat Storage::url() dipanggil.
        if ($path === false) {
            throw new ApiException('Gagal menyimpan gambar. Silakan coba lagi.', 'UPLOAD_FAILED', 500);
        }

        $this->audit->record($request->user(), 'product.image_uploaded', Product::class, null, null, [
            'path' => $path,
        ]);

        return $this->created([
            'path' => $path,
            'url' => Storage::disk('public')->url($path),
        ], 'Gambar produk berhasil diunggah.');
    }

    /**
     * Replace the product gallery with the given image URLs, in
     * order. The first URL is the main image.
     *
     * @param  array<int, string>  $urls
     */
    private function syncImages(Product $product, array $urls): void
    {
        $product->images()->delete();

        foreach (array_values($urls) as $index => $url) {
            $product->images()->create([
                'url' => $url,
                'sort_order' => $index,
            ]);
        }
    }

    /**
     * SKUs are stored uppercased and the column is unique. The update
     * endpoint had no unique rule at all (and store's rule is
     * case-sensitive), so a duplicate SKU used to surface as a 500 from
     * the database instead of a clean 422. Checked inside the same
     * transaction, so duplicates within one request are caught too.
     */
    /**
     * assertSkuAvailable() dan slug acak adalah check-then-insert:
     * request bersamaan bisa menyelinap di antara pemeriksaan dan
     * INSERT lalu menabrak unique index. Ubah tabrakan itu menjadi
     * 422 yang bersih, bukan 500. Transaksi sudah rollback saat
     * exception ini tertangkap, jadi tidak ada produk setengah jadi.
     */
    private function throwOnUniqueViolation(QueryException $e): never
    {
        if (in_array((string) $e->getCode(), ['23000', '23505'], true)) {
            $message = strtolower($e->getMessage());

            if (str_contains($message, 'sku')) {
                throw new ApiException('SKU sudah digunakan varian lain.', 'SKU_DUPLICATE', 422);
            }

            if (str_contains($message, 'slug')) {
                throw new ApiException('Slug produk bentrok dengan produk lain. Silakan coba lagi.', 'SLUG_DUPLICATE', 422);
            }
        }

        throw $e;
    }

    private function assertSkuAvailable(string $sku, ?int $ignoreVariantId = null): void
    {
        $exists = ProductVariant::query()
            ->where('sku', $sku)
            ->when($ignoreVariantId !== null, fn ($q) => $q->where('id', '!=', $ignoreVariantId))
            ->exists();

        if ($exists) {
            throw new ApiException("SKU {$sku} sudah digunakan varian lain.", 'SKU_DUPLICATE', 422);
        }
    }
}
