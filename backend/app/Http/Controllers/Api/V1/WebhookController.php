<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Payment\PaymentService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WebhookController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly PaymentService $paymentService) {}

    public function midtrans(Request $request): JsonResponse
    {
        $order = $this->paymentService->handleMidtransWebhook($request->all(), true);

        return $this->success([
            'order_number' => $order->order_number,
            'status' => $order->status->value,
        ], 'Webhook processed.');
    }
}
