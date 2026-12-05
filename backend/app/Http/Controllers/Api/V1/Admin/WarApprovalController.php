<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\WarEvent;
use App\Services\WarApprovalService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WarApprovalController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly WarApprovalService $approvalService) {}

    /**
     * Antrean persetujuan satu event war, urut FIFO (checkout paling awal
     * di posisi pertama). Sisa stok per item ikut disertakan agar admin
     * tahu berapa slot yang masih bisa di-approve.
     */
    public function index(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $event = WarEvent::query()->with('items')->findOrFail($id);

        $queue = Order::query()
            ->with(['user:id,name,email,phone', 'items', 'payment'])
            ->where('war_event_id', $event->id)
            ->where('status', OrderStatus::PendingApproval->value)
            ->orderBy('created_at')
            ->orderBy('id')
            ->paginate($validated['per_page'] ?? 20);

        return $this->paginated($queue, 'Antrean persetujuan dimuat.', [
            'event_items' => $event->items->map(fn ($item): array => [
                'id' => $item->id,
                'allocated_stock' => $item->allocated_stock,
                'remaining_stock' => $item->remaining_stock,
            ])->values()->all(),
        ]);
    }

    public function approve(Request $request, int $id): JsonResponse
    {
        $order = Order::query()->findOrFail($id);

        $approved = $this->approvalService->approve($order, $request->user());

        return $this->success($approved, 'Pesanan disetujui. Instruksi pembayaran telah dibuat untuk pembeli.');
    }

    public function reject(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:300'],
        ]);

        $order = Order::query()->findOrFail($id);

        $rejected = $this->approvalService->reject($order, $request->user(), $validated['reason'] ?? null);

        return $this->success($rejected, 'Pesanan ditolak dari antrean persetujuan.');
    }
}
