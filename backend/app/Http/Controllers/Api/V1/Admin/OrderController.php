<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\AuditLogService;
use App\Services\OrderExpirationService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class OrderController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly OrderExpirationService $expirationService,
        private readonly AuditLogService $audit,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = Order::query()
            ->with(['user:id,name,email,phone', 'items', 'payment', 'warEvent:id,title'])
            ->latest('id');

        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }

        if ($method = $request->query('payment_method')) {
            $query->where('payment_method', $method);
        }

        if ($warEventId = $request->query('war_event_id')) {
            $query->where('war_event_id', (int) $warEventId);
        }

        return $this->success($query->paginate(15));
    }

    public function updateStatus(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', Rule::enum(OrderStatus::class)],
        ]);

        $target = OrderStatus::from($validated['status']);
        $order = Order::query()->findOrFail($id);
        $oldStatus = $order->status;

        if (! $oldStatus->canTransitionTo($target)) {
            throw new ApiException(
                "Transisi status dari {$oldStatus->value} ke {$target->value} tidak valid.",
                'INVALID_STATUS_TRANSITION',
                422,
            );
        }

        if ($target === OrderStatus::Cancelled || $target === OrderStatus::Expired) {
            $order = $this->expirationService->releaseOrder($order->id, $target) ?? $order;
        } else {
            $updates = ['status' => $target];
            if ($target === OrderStatus::Completed) {
                $updates['completed_at'] = now();
            }
            $order->update($updates);
        }

        $this->audit->record(
            $request->user(),
            'order.status_updated',
            Order::class,
            $order->id,
            ['status' => $oldStatus->value],
            ['status' => $target->value],
        );

        return $this->success($order->fresh(['items', 'payment']), 'Status pesanan diperbarui.');
    }

    public function ship(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'tracking_number' => ['required', 'string', 'min:5', 'max:100'],
            'courier_code' => ['sometimes', 'string', 'max:30'],
        ]);

        $order = Order::query()->findOrFail($id);
        if (! in_array($order->status, [OrderStatus::Paid, OrderStatus::Processing], true)) {
            throw new ApiException(
                'Pesanan hanya bisa dikirim jika berstatus paid atau processing.',
                'ORDER_NOT_READY_TO_SHIP',
                422,
            );
        }

        $oldValues = ['status' => $order->status->value, 'tracking_number' => $order->tracking_number];

        $order->update([
            'status' => OrderStatus::Shipped,
            'tracking_number' => trim($validated['tracking_number']),
            'courier_code' => $validated['courier_code'] ?? $order->courier_code,
            'shipped_at' => now(),
        ]);

        $this->audit->record(
            $request->user(),
            'order.shipped',
            Order::class,
            $order->id,
            $oldValues,
            ['status' => OrderStatus::Shipped->value, 'tracking_number' => $order->tracking_number],
        );

        return $this->success($order->fresh(['items', 'payment']), 'Nomor resi disimpan & pesanan ditandai dikirim.');
    }
}
