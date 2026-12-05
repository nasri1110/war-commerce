<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\Wishlist;
use App\Traits\ApiResponse;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WishlistController extends Controller
{
    use ApiResponse;

    /**
     * Daftar wishlist milik user login, terbaru dulu.
     * Semua query dibatasi relasi user login (IDOR-safe).
     *
     * Produk yang sudah dinonaktifkan admin tetap ditampilkan dengan
     * is_active=false agar user tahu itemnya tidak lagi tersedia dan
     * bisa menghapusnya sendiri; produk terhapus tidak muncul karena
     * FK cascade ikut menghapus baris wishlist-nya.
     */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $paginator = $request->user()
            ->wishlists()
            ->with([
                'product.category:id,name,slug',
                'product.variants' => fn ($q) => $q->where('is_active', true)->orderBy('price'),
                'product.images',
            ])
            ->latest('id')
            ->paginate($validated['per_page'] ?? 12);

        $paginator->through(fn (Wishlist $item): array => $this->present($item));

        return $this->paginated($paginator);
    }

    /**
     * Daftar product_id wishlist user login (untuk state hati di kartu produk).
     */
    public function ids(Request $request): JsonResponse
    {
        $ids = $request->user()
            ->wishlists()
            ->orderBy('id')
            ->pluck('product_id')
            ->map(fn ($id): int => (int) $id)
            ->values()
            ->all();

        return $this->success($ids);
    }

    /**
     * Tambah produk ke wishlist (idempoten: tambah dua kali = satu baris).
     *
     * Keputusan: hanya produk AKTIF yang bisa ditambahkan. Produk tidak
     * ditemukan maupun nonaktif sama-sama 404 PRODUCT_NOT_FOUND agar
     * keberadaan produk nonaktif tidak bocor (konsisten dengan katalog
     * publik yang hanya menampilkan produk aktif).
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'min:1'],
        ]);

        $product = Product::query()
            ->whereKey((int) $validated['product_id'])
            ->where('is_active', true)
            ->first();

        if ($product === null) {
            throw new ApiException('Produk tidak ditemukan.', 'PRODUCT_NOT_FOUND', 404);
        }

        $user = $request->user();

        try {
            $item = Wishlist::firstOrCreate([
                'user_id' => $user->id,
                'product_id' => $product->id,
            ]);
        } catch (UniqueConstraintViolationException) {
            // Dua request bersamaan lolos firstOrCreate: baris pemenang
            // dipakai ulang agar respons tetap idempoten.
            $item = Wishlist::query()
                ->where('user_id', $user->id)
                ->where('product_id', $product->id)
                ->firstOrFail();
        }

        $item->load([
            'product.category:id,name,slug',
            'product.variants' => fn ($q) => $q->where('is_active', true)->orderBy('price'),
            'product.images',
        ]);

        if ($item->wasRecentlyCreated) {
            return $this->created($this->present($item), 'Produk ditambahkan ke wishlist.');
        }

        return $this->success($this->present($item), 'Produk sudah ada di wishlist.');
    }

    /**
     * Hapus produk dari wishlist (idempoten: tidak ada pun tetap sukses).
     * Dibatasi user login — menghapus product_id milik user lain tidak
     * berpengaruh apa pun pada data mereka.
     */
    public function destroy(Request $request, int $productId): JsonResponse
    {
        $request->user()
            ->wishlists()
            ->where('product_id', $productId)
            ->delete();

        return $this->success([
            'product_id' => $productId,
        ], 'Produk dihapus dari wishlist.');
    }

    /**
     * Ringkasan item wishlist mengikuti pola kartu katalog: thumbnail
     * (gambar pertama, jatuh ke thumbnail_url), harga varian aktif
     * termurah, total stok varian aktif, plus daftar varian ringkas
     * agar frontend bisa langsung menambah ke keranjang.
     *
     * @return array<string, mixed>
     */
    private function present(Wishlist $item): array
    {
        $product = $item->product;
        $variants = $product->variants;

        return [
            'id' => $item->id,
            'product_id' => $item->product_id,
            'created_at' => $item->created_at?->toISOString(),
            'product' => [
                'id' => $product->id,
                'name' => $product->name,
                'slug' => $product->slug,
                'thumbnail_url' => $product->images->first()?->url ?? $product->thumbnail_url,
                'is_active' => $product->is_active,
                'category' => $product->category ? [
                    'id' => $product->category->id,
                    'name' => $product->category->name,
                    'slug' => $product->category->slug,
                ] : null,
                'min_price' => $variants->isNotEmpty() ? (int) $variants->min('price') : null,
                'total_stock' => (int) $variants->sum('stock_regular'),
                'variants' => $variants->map(fn ($variant): array => [
                    'id' => $variant->id,
                    'name' => $variant->name,
                    'price' => (int) $variant->price,
                    'stock_regular' => (int) $variant->stock_regular,
                    'is_active' => $variant->is_active,
                ])->values()->all(),
            ],
        ];
    }
}
