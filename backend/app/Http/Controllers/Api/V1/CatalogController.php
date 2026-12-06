<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\WarEventStatus;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\WarEvent;
use App\Services\ReviewService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class CatalogController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly ReviewService $reviews) {}

    public function products(Request $request): JsonResponse
    {
        $cacheKey = 'catalog:products:'.md5(json_encode([
            'q' => (string) $request->query('q', ''),
            'category' => (string) $request->query('category', ''),
            'page' => (int) $request->query('page', 1),
        ]));

        // Cache plain arrays, never Eloquent/paginator objects: object
        // serialization through the cache store is fragile (incomplete
        // class errors) and the JSON shape stays identical either way.
        $products = Cache::remember($cacheKey, now()->addSeconds(30), function () use ($request) {
            $query = Product::query()
                ->with(['category:id,name,slug', 'variants' => fn ($q) => $q->where('is_active', true)->orderBy('price'), 'images'])
                ->where('is_active', true);

            if ($search = trim((string) $request->query('q', ''))) {
                // Escape LIKE wildcards so a search for "%" or "_" cannot
                // act as a match-all pattern. LOWER() on both sides keeps
                // the match case-insensitive on PostgreSQL too (plain
                // LIKE is case-sensitive there, unlike SQLite).
                $pattern = '%'.mb_strtolower(addcslashes($search, '%_\\')).'%';
                $query->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern]);
            }

            if ($categorySlug = $request->query('category')) {
                $query->whereHas('category', fn ($q) => $q->where('slug', $categorySlug));
            }

            return $query->latest('id')->paginate(12)->toArray();
        });

        return $this->success($products);
    }

    public function productDetail(string $slug): JsonResponse
    {
        $product = Cache::remember("catalog:product:{$slug}", now()->addSeconds(30), fn () => Product::query()
            ->with(['category:id,name,slug', 'variants' => fn ($q) => $q->where('is_active', true)->orderBy('price'), 'images'])
            ->where('slug', $slug)
            ->where('is_active', true)
            ->firstOrFail()
            ->toArray());

        // Ringkasan ulasan dihitung segar di luar cache produk agar
        // ulasan baru / moderasi langsung tercermin; field lama tidak
        // berubah, review_summary hanya tambahan.
        $product['review_summary'] = $this->reviews->summaryForProduct((int) $product['id']);

        return $this->success($product);
    }

    public function warEvents(): JsonResponse
    {
        // Finished releases (end_at in the past) drop off the landing
        // page automatically; the 10s cache only delays that by seconds.
        // They reappear when an admin reschedules them with a future
        // end_at. The close-finished command also flips their status to
        // Ended so admin lists and reports stay truthful.
        $events = Cache::remember('catalog:war-events', now()->addSeconds(10), fn () => WarEvent::query()
            ->with(['items.productVariant.product.images'])
            ->whereIn('status', [WarEventStatus::Active->value, WarEventStatus::Scheduled->value])
            ->where('end_at', '>', now())
            ->orderBy('start_at')
            ->get()
            ->map(fn (WarEvent $event): array => $this->serializeWarEvent($event))
            ->all());

        return $this->success($events);
    }

    public function warEventDetail(string $slug): JsonResponse
    {
        // Short TTL: stock figures are display-only here; checkout always
        // re-validates against the database under row locks.
        $event = Cache::remember("catalog:war-event:{$slug}", now()->addSeconds(5), fn () => $this->serializeWarEvent(
            WarEvent::query()
                ->with(['items.productVariant.product.images'])
                ->where('slug', $slug)
                ->where('status', '!=', WarEventStatus::Draft->value)
                ->firstOrFail()
        ));

        return $this->success($event);
    }

    private function serializeWarEvent(WarEvent $event): array
    {
        return [
            'id' => $event->id,
            'title' => $event->title,
            'slug' => $event->slug,
            'description' => $event->description,
            'banner_url' => $event->banner_url,
            'start_at' => $event->start_at->toISOString(),
            'end_at' => $event->end_at->toISOString(),
            'allow_cod' => $event->allow_cod,
            'checkout_mode' => $event->checkout_mode->value,
            'payment_timeout_minutes' => $event->payment_timeout_minutes,
            'status' => $event->status->value,
            'is_live_now' => $event->isLiveNow(),
            'items' => $event->items->map(fn ($item): array => [
                'id' => $item->id,
                'war_price' => $item->war_price,
                'allocated_stock' => $item->allocated_stock,
                'remaining_stock' => $item->remaining_stock,
                'max_qty_per_user' => $item->max_qty_per_user,
                'product_variant' => [
                    'id' => $item->productVariant->id,
                    'sku' => $item->productVariant->sku,
                    'name' => $item->productVariant->name,
                    'regular_price' => $item->productVariant->price,
                    'weight_gram' => $item->productVariant->weight_gram,
                    'product' => [
                        'id' => $item->productVariant->product->id,
                        'name' => $item->productVariant->product->name,
                        'slug' => $item->productVariant->product->slug,
                        'thumbnail_url' => $item->productVariant->product->thumbnail_url,
                        // Galeri lengkap (terurut) agar kartu rilis di
                        // landing bisa menampilkan slider foto; field
                        // tambahan, bentuk respons lama tidak berubah.
                        'images' => $item->productVariant->product->images
                            ->map(fn ($image): array => [
                                'id' => $image->id,
                                'url' => $image->url,
                                'sort_order' => $image->sort_order,
                            ])->values()->all(),
                    ],
                ],
            ])->values()->all(),
        ];
    }
}
