<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\CartService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CartController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly CartService $cartService) {}

    public function index(Request $request): JsonResponse
    {
        return $this->success($this->cartService->summary($request->user()));
    }

    public function addItem(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'war_event_item_id' => ['nullable', 'integer', 'exists:war_event_items,id'],
            'qty' => ['required', 'integer', 'min:1', 'max:20'],
        ]);

        $summary = $this->cartService->addItem(
            user: $request->user(),
            variantId: (int) $validated['product_variant_id'],
            qty: (int) $validated['qty'],
            warEventItemId: isset($validated['war_event_item_id']) ? (int) $validated['war_event_item_id'] : null,
        );

        return $this->created($summary, 'Item ditambahkan ke keranjang.');
    }

    public function updateItem(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'qty' => ['required', 'integer', 'min:1', 'max:20'],
        ]);

        $summary = $this->cartService->updateItemQty($request->user(), $id, (int) $validated['qty']);

        return $this->success($summary, 'Jumlah item keranjang diperbarui.');
    }

    public function removeItem(Request $request, int $id): JsonResponse
    {
        $summary = $this->cartService->removeItem($request->user(), $id);

        return $this->success($summary, 'Item dihapus dari keranjang.');
    }

    public function clear(Request $request): JsonResponse
    {
        $this->cartService->clear($request->user());

        return $this->success($this->cartService->summary($request->user()), 'Keranjang dikosongkan.');
    }
}
