<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\WarEventStatus;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\WarEvent;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CatalogController extends Controller
{
    use ApiResponse;

    public function products(Request $request): JsonResponse
    {
        $query = Product::query()
            ->with(['category:id,name,slug', 'variants' => fn ($q) => $q->where('is_active', true)->orderBy('price')])
            ->where('is_active', true);

        if ($search = trim((string) $request->query('q', ''))) {
            $query->where('name', 'like', "%{$search}%");
        }

        if ($categorySlug = $request->query('category')) {
            $query->whereHas('category', fn ($q) => $q->where('slug', $categorySlug));
        }

        $products = $query->latest('id')->paginate(12);

        return $this->success($products);
    }

    public function productDetail(string $slug): JsonResponse
    {
        $product = Product::query()
            ->with(['category:id,name,slug', 'variants' => fn ($q) => $q->where('is_active', true)->orderBy('price')])
            ->where('slug', $slug)
            ->where('is_active', true)
            ->firstOrFail();

        return $this->success($product);
    }

    public function warEvents(): JsonResponse
    {
        $events = WarEvent::query()
            ->with(['items.productVariant.product'])
            ->whereIn('status', [WarEventStatus::Active->value, WarEventStatus::Scheduled->value])
            ->orderBy('start_at')
            ->get()
            ->map(fn (WarEvent $event): array => $this->serializeWarEvent($event));

        return $this->success($events);
    }

    public function warEventDetail(string $slug): JsonResponse
    {
        $event = WarEvent::query()
            ->with(['items.productVariant.product'])
            ->where('slug', $slug)
            ->where('status', '!=', WarEventStatus::Draft->value)
            ->firstOrFail();

        return $this->success($this->serializeWarEvent($event));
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
                    ],
                ],
            ])->values(),
        ];
    }
}
