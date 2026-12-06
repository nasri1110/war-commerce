<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\OrderStatus;
use App\Enums\ReviewStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Review;
use App\Services\ReviewService;
use App\Traits\ApiResponse;
use Illuminate\Database\QueryException;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class ReviewController extends Controller
{
    use ApiResponse;

    /**
     * Status pesanan minimum untuk boleh mengulas: shipped atau
     * completed. Completed di sistem ini di-set manual oleh admin
     * (tidak ada konfirmasi terima dari pembeli), jadi menunggu
     * completed saja membuat ulasan tergantung klik admin; shipped
     * berarti pesanan sudah lunas dan diserahkan ke kurir. Status
     * sebelum shipped (paid/processing) belum boleh karena barang
     * belum berangkat.
     *
     * @var array<int, OrderStatus>
     */
    private const REVIEWABLE_STATUSES = [OrderStatus::Shipped, OrderStatus::Completed];

    public function __construct(private readonly ReviewService $reviews) {}

    /**
     * Ulasan publik satu produk (hanya visible, terbaru dulu).
     * Nama pembeli disamarkan; tidak ada email/user_id yang bocor.
     */
    public function productReviews(Request $request, string $slug): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $product = Product::query()
            ->where('slug', $slug)
            ->where('is_active', true)
            ->firstOrFail();

        $paginator = Review::query()
            ->visible()
            ->where('product_id', $product->id)
            ->with('user:id,name')
            ->latest('id')
            ->paginate($validated['per_page'] ?? 10);

        $paginator->through(fn (Review $review): array => $this->presentPublic($review));

        return $this->paginated($paginator, 'OK', [
            'review_summary' => $this->reviews->summaryForProduct($product->id),
        ]);
    }

    /**
     * Ulasan milik user login (untuk halaman detail pesanan:
     * menentukan item mana yang sudah/belum diulas). Filter opsional
     * order_item_ids (CSV) membatasi ke item pesanan yang sedang
     * dibuka.
     */
    public function mine(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
            'order_item_ids' => ['sometimes', 'nullable', 'string', 'max:500', 'regex:/^\d+(,\d+)*$/'],
        ]);

        $query = Review::query()
            ->where('user_id', $request->user()->id)
            ->with('product:id,name,slug')
            ->latest('id');

        if (! empty($validated['order_item_ids'])) {
            $ids = array_map('intval', explode(',', $validated['order_item_ids']));
            $query->whereIn('order_item_id', $ids);
        }

        $paginator = $query->paginate($validated['per_page'] ?? 50);
        $paginator->through(fn (Review $review): array => $this->presentOwner($review));

        return $this->paginated($paginator);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'order_item_id' => ['required', 'integer', 'exists:order_items,id'],
            'rating' => ['required', 'integer', 'min:1', 'max:5'],
            'body' => ['nullable', 'string', 'max:1000'],
            'image_url' => ['nullable', 'url:http,https', 'max:500', $this->ownReviewImageUrlRule()],
        ]);

        $user = $request->user();

        // Item hanya terlihat bila pesanannya milik user login;
        // milik user lain -> 404 agar keberadaannya tidak bocor.
        $orderItem = OrderItem::query()
            ->with(['order', 'productVariant.product'])
            ->whereHas('order', fn ($q) => $q->where('user_id', $user->id))
            ->findOrFail($validated['order_item_id']);

        if (! in_array($orderItem->order->status, self::REVIEWABLE_STATUSES, true)) {
            throw new ApiException(
                'Ulasan hanya dapat diberikan setelah pesanan dikirim.',
                'REVIEW_NOT_ALLOWED',
                422,
            );
        }

        if (Review::query()->where('order_item_id', $orderItem->id)->exists()) {
            throw new ApiException(
                'Item pesanan ini sudah diulas. Sunting ulasan yang ada bila ingin mengubahnya.',
                'REVIEW_ALREADY_EXISTS',
                422,
            );
        }

        // Produk selalu diturunkan di server dari order_item;
        // product_id dari klien tidak pernah dipercaya/dipakai.
        $productId = $orderItem->productVariant?->product_id;
        if ($productId === null) {
            throw new ApiException('Produk untuk item pesanan ini tidak ditemukan.', 'REVIEW_PRODUCT_NOT_FOUND', 422);
        }

        try {
            $review = Review::create([
                'user_id' => $user->id,
                'product_id' => $productId,
                'order_item_id' => $orderItem->id,
                'rating' => $validated['rating'],
                'body' => $this->reviews->sanitizeBody($validated['body'] ?? null),
                'image_url' => $validated['image_url'] ?? null,
                'status' => ReviewStatus::Visible,
            ]);
        } catch (QueryException $e) {
            // Balapan dua request bersamaan: unique index order_item_id
            // menangkap yang lolos dari cek exists() di atas.
            if (in_array((string) $e->getCode(), ['23000', '23505'], true)) {
                throw new ApiException(
                    'Item pesanan ini sudah diulas. Sunting ulasan yang ada bila ingin mengubahnya.',
                    'REVIEW_ALREADY_EXISTS',
                    422,
                );
            }

            throw $e;
        }

        $review->load(['user:id,name', 'product:id,name,slug']);
        $this->reviews->notifyStaffNewReview($review);

        return $this->created($this->presentOwner($review), 'Ulasan berhasil dikirim.');
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'rating' => ['sometimes', 'required', 'integer', 'min:1', 'max:5'],
            'body' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'image_url' => ['sometimes', 'nullable', 'url:http,https', 'max:500', $this->ownReviewImageUrlRule()],
        ]);

        // Query dibatasi pemilik: ulasan user lain -> 404.
        $review = Review::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($id);

        $attributes = [];
        if (array_key_exists('rating', $validated)) {
            $attributes['rating'] = $validated['rating'];
        }
        if (array_key_exists('body', $validated)) {
            $attributes['body'] = $this->reviews->sanitizeBody($validated['body']);
        }
        if (array_key_exists('image_url', $validated)) {
            $attributes['image_url'] = $validated['image_url'];
        }

        // Status moderasi tidak berubah oleh edit pemilik: ulasan yang
        // disembunyikan admin tetap hidden sampai admin menampilkannya.
        $review->update($attributes);
        $review->load('product:id,name,slug');

        return $this->success($this->presentOwner($review), 'Ulasan diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $review = Review::query()
            ->where('user_id', $request->user()->id)
            ->findOrFail($id);

        $this->deleteStoredImage($review->image_url);
        $review->delete();

        return $this->success(null, 'Ulasan dihapus.');
    }

    /**
     * Upload foto ulasan; pola sama dengan upload-image admin:
     * validasi isi file (image/mimes), nama acak dari store() di
     * disk public folder reviews/, disajikan sebagai file statis.
     */
    public function uploadImage(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'image' => ['required', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $path = $validated['image']->store('reviews', 'public');

        if ($path === false) {
            throw new ApiException('Gagal menyimpan gambar. Silakan coba lagi.', 'UPLOAD_FAILED', 500);
        }

        return $this->created([
            'path' => $path,
            'url' => Storage::disk('public')->url($path),
        ], 'Foto ulasan berhasil diunggah.');
    }

    /**
     * Hapus file foto bila URL-nya menunjuk ke disk public kita.
     * Best-effort: URL eksternal dibiarkan, kegagalan hapus tidak
     * menggagalkan penghapusan ulasan.
     */
    /**
     * image_url ulasan hanya boleh menunjuk file hasil upload-image
     * kita sendiri (/storage/reviews/...). URL eksternal bebas akan
     * dirender ke semua pengunjung (hotlink/tracking/konten tak
     * terkendali), jadi ditolak di validasi.
     */
    private function ownReviewImageUrlRule(): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail): void {
            if ($value === null || $value === '') {
                return;
            }

            $path = (string) parse_url((string) $value, PHP_URL_PATH);

            if (! preg_match('#/storage/reviews/[A-Za-z0-9._-]+$#', $path)) {
                $fail('URL foto ulasan harus berasal dari unggahan foto ulasan.');
            }
        };
    }

    private function deleteStoredImage(?string $imageUrl): void
    {
        if ($imageUrl === null) {
            return;
        }

        $marker = '/storage/';
        $pos = strpos($imageUrl, $marker);
        if ($pos === false) {
            return;
        }

        $path = substr($imageUrl, $pos + strlen($marker));
        if (str_starts_with($path, 'reviews/')) {
            Storage::disk('public')->delete($path);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function presentPublic(Review $review): array
    {
        return [
            'id' => $review->id,
            'rating' => $review->rating,
            'body' => $review->body,
            'image_url' => $review->image_url,
            'buyer_name' => Review::maskBuyerName($review->user?->name),
            'created_at' => $review->created_at?->toISOString(),
            'updated_at' => $review->updated_at?->toISOString(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function presentOwner(Review $review): array
    {
        return [
            'id' => $review->id,
            'user_id' => $review->user_id,
            'product_id' => $review->product_id,
            'order_item_id' => $review->order_item_id,
            'rating' => $review->rating,
            'body' => $review->body,
            'image_url' => $review->image_url,
            'status' => $review->status->value,
            'product' => $review->relationLoaded('product') && $review->product !== null ? [
                'id' => $review->product->id,
                'name' => $review->product->name,
                'slug' => $review->product->slug,
            ] : null,
            'created_at' => $review->created_at?->toISOString(),
            'updated_at' => $review->updated_at?->toISOString(),
        ];
    }
}
