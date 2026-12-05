<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\OrderStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\Payment\PaymentService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrderController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly PaymentService $paymentService) {}

    public function index(Request $request): JsonResponse
    {
        $orders = $request->user()
            ->orders()
            ->with(['items', 'payment', 'warEvent:id,title,slug'])
            ->latest('id')
            ->paginate(10);

        return $this->success($orders);
    }

    public function show(Request $request, string $orderNumber): JsonResponse
    {
        $order = $request->user()
            ->orders()
            ->with(['items.productVariant.product', 'payment', 'warEvent:id,title,slug'])
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        // Posisi antrean FIFO untuk order mode persetujuan admin yang masih
        // menunggu (1 = paling depan). Hanya dihitung untuk pemilik order.
        if ($order->status === OrderStatus::PendingApproval && $order->war_event_id !== null) {
            $position = Order::query()
                ->where('war_event_id', $order->war_event_id)
                ->where('status', OrderStatus::PendingApproval->value)
                ->where('id', '<=', $order->id)
                ->count();

            $order->setAttribute('approval_queue_position', $position);
        }

        return $this->success($order);
    }

    /**
     * Local/Mock-mode payment settlement helper so QA & client demos can simulate instant QRIS/VA webhook.
     * Hard-disabled unless ALLOW_PAYMENT_SIMULATION=true AND the environment is local/testing,
     * so a production deploy can never mark orders as paid through this endpoint.
     */
    public function simulatePay(Request $request, string $orderNumber): JsonResponse
    {
        if (! config('wardrop.allow_payment_simulation') || ! app()->environment(['local', 'testing'])) {
            throw new ApiException('Simulasi pembayaran hanya tersedia di mode sandbox/mock.', 'SIMULATION_DISABLED', 403);
        }

        $order = $request->user()
            ->orders()
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        $updated = $this->paymentService->markAsPaid($order->id, [
            'simulated_by_user_id' => $request->user()->id,
            'transaction_status' => 'settlement',
        ]);

        return $this->success($updated, 'Pembayaran berhasil disimulasikan sebagai Lunas.');
    }
}
