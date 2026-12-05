<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProductController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $products = Product::query()
            ->with(['category:id,name,slug', 'variants'])
            ->latest('id')
            ->paginate(15);

        return $this->success($products);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'category_id' => ['nullable', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'thumbnail_url' => ['nullable', 'url', 'max:500'],
            'is_active' => ['sometimes', 'boolean'],
            'variants' => ['required', 'array', 'min:1'],
            'variants.*.sku' => ['required', 'string', 'max:80', 'unique:product_variants,sku'],
            'variants.*.name' => ['required', 'string', 'max:120'],
            'variants.*.price' => ['required', 'integer', 'min:1000'],
            'variants.*.weight_gram' => ['required', 'integer', 'min:1'],
            'variants.*.stock_regular' => ['required', 'integer', 'min:0'],
        ]);

        $product = DB::transaction(function () use ($validated, $request): Product {
            $slug = Str::slug($validated['name']).'-'.strtolower(Str::random(4));
            $product = Product::create([
                'category_id' => $validated['category_id'] ?? null,
                'name' => $validated['name'],
                'slug' => $slug,
                'description' => $validated['description'] ?? null,
                'thumbnail_url' => $validated['thumbnail_url'] ?? null,
                'is_active' => $validated['is_active'] ?? true,
            ]);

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

            return $product->load(['category', 'variants']);
        });

        return $this->created($product, 'Produk berhasil dibuat.');
    }

    public function show(int $id): JsonResponse
    {
        $product = Product::query()->with(['category', 'variants'])->findOrFail($id);

        return $this->success($product);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $product = Product::query()->with('variants')->findOrFail($id);

        $validated = $request->validate([
            'category_id' => ['nullable', 'exists:categories,id'],
            'name' => ['sometimes', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'thumbnail_url' => ['nullable', 'url', 'max:500'],
            'is_active' => ['sometimes', 'boolean'],
            'variants' => ['sometimes', 'array', 'min:1'],
            'variants.*.id' => ['nullable', 'integer'],
            'variants.*.sku' => ['required_with:variants', 'string', 'max:80'],
            'variants.*.name' => ['required_with:variants', 'string', 'max:120'],
            'variants.*.price' => ['required_with:variants', 'integer', 'min:1000'],
            'variants.*.weight_gram' => ['required_with:variants', 'integer', 'min:1'],
            'variants.*.stock_regular' => ['required_with:variants', 'integer', 'min:0'],
            'variants.*.is_active' => ['sometimes', 'boolean'],
        ]);

        $oldSnapshot = $product->toArray();

        $updated = DB::transaction(function () use ($product, $validated, $oldSnapshot, $request): Product {
            $product->update(collect($validated)->only(['category_id', 'name', 'description', 'thumbnail_url', 'is_active'])->toArray());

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

            $fresh = $product->fresh(['category', 'variants']);
            $this->audit->record($request->user(), 'product.updated', Product::class, $product->id, $oldSnapshot, $fresh->toArray());

            return $fresh;
        });

        return $this->success($updated, 'Produk diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $product = Product::query()->findOrFail($id);
        $product->update(['is_active' => false]);
        $this->audit->record($request->user(), 'product.deactivated', Product::class, $product->id, ['is_active' => true], ['is_active' => false]);

        return $this->success(null, 'Produk dinonaktifkan.');
    }

    public function categories(): JsonResponse
    {
        return $this->success(Category::query()->orderBy('name')->get());
    }

    /**
     * SKUs are stored uppercased and the column is unique. The update
     * endpoint had no unique rule at all (and store's rule is
     * case-sensitive), so a duplicate SKU used to surface as a 500 from
     * the database instead of a clean 422. Checked inside the same
     * transaction, so duplicates within one request are caught too.
     */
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
