<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\CartService;
use App\Services\ShippingService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ShippingController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly ShippingService $shipping,
        private readonly CartService $cartService,
    ) {}

    public function rates(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'address_id' => ['required', 'integer'],
        ]);

        $address = $request->user()->addresses()->findOrFail((int) $validated['address_id']);
        $cart = $this->cartService->summary($request->user());
        $weight = max(500, (int) $cart['total_weight_gram']);

        return $this->success([
            'address_id' => $address->id,
            'total_weight_gram' => $weight,
            'options' => $this->shipping->calculateRates($address, $weight),
        ]);
    }
}
