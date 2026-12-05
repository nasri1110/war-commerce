<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Enums\PaymentStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\AuditLogService;
use App\Services\OrderExpirationService;
use App\Services\OrderNotificationService;
use App\Services\RefundService;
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
        private readonly OrderNotificationService $notifications,
        private readonly RefundService $refundService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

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

        return $this->paginated($query->paginate($validated['per_page'] ?? 15));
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

        // Rejected (hanya dari PendingApproval) juga lewat releaseOrder
        // agar pembayaran dibatalkan dan kuota kupon dikembalikan di
        // transaksi yang sama, konsisten dengan endpoint reject antrean.
        if ($target === OrderStatus::Cancelled || $target === OrderStatus::Expired || $target === OrderStatus::Rejected) {
            $order = $this->expirationService->releaseOrder($order->id, $target) ?? $order;

            // releaseOrder() deliberately refuses to expire an order before
            // its payment deadline. Without this check the endpoint would
            // report success (and write a false audit entry) while the
            // order is still pending_payment.
            if ($order->status !== $target) {
                throw new ApiException(
                    "Pesanan belum dapat diubah ke status {$target->value} (batas waktu pembayaran belum tercapai).",
                    'ORDER_NOT_RELEASABLE',
                    422,
                );
            }
        } else {
            $updates = ['status' => $target];
            if ($target === OrderStatus::Completed) {
                $updates['completed_at'] = now();
            }
            if ($target === OrderStatus::Paid) {
                $updates['paid_at'] = now();
            }
            $order->update($updates);

            // Keep the payment record in sync: an order marked Paid by an
            // admin must not keep a Pending payment with paid_at = null.
            if ($target === OrderStatus::Paid && $order->payment) {
                $order->payment->update([
                    'status' => PaymentStatus::Paid,
                    'paid_at' => now(),
                ]);
            }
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

    /**
     * Proses refund order lunas yang belum dikirim. Kegagalan gateway
     * mengembalikan order berstatus refund failed (HTTP 200) agar
     * admin bisa retry lewat endpoint yang sama.
     */
    public function refund(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:300'],
            'refund_reference' => ['nullable', 'string', 'max:120'],
        ]);

        $order = $this->refundService->process(
            $id,
            $request->user(),
            $validated['reason'] ?? null,
            $validated['refund_reference'] ?? null,
        );

        $message = $order->refund_status === \App\Enums\RefundStatus::Failed
            ? 'Refund gagal diproses gateway. Coba lagi nanti.'
            : 'Refund berhasil diproses.';

        return $this->success($order, $message);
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

        // Beri tahu pembeli pesanan sudah dikirim (beserta nomor resi).
        // Kegagalan notifikasi tidak menggagalkan pengiriman.
        $this->notifications->notifyBuyerShipped($order);

        return $this->success($order->fresh(['items', 'payment']), 'Nomor resi disimpan & pesanan ditandai dikirim.');
    }
}
