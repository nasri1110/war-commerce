<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\AuditLogService;
use App\Services\OrderExpirationService;
use App\Services\OrderExportService;
use App\Services\OrderNotificationService;
use App\Services\Payment\PaymentService;
use App\Services\RefundService;
use App\Services\ShippingLabelService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class OrderController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly OrderExpirationService $expirationService,
        private readonly AuditLogService $audit,
        private readonly OrderNotificationService $notifications,
        private readonly RefundService $refundService,
        private readonly ShippingLabelService $shippingLabels,
        private readonly OrderExportService $exporter,
        private readonly PaymentService $paymentService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
            'status' => ['sometimes', 'nullable', Rule::enum(OrderStatus::class)],
            'statuses' => ['sometimes', 'nullable', 'string', 'max:200'],
            'payment_method' => ['sometimes', 'nullable', Rule::enum(PaymentMethod::class)],
            'war_event_id' => ['sometimes', 'nullable', 'integer'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
            'date_from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'date_to' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ]);

        $filters = $this->exporter->normalizeFilters($validated);

        $query = Order::query()
            ->with(['user:id,name,email,phone', 'items', 'payment', 'warEvent:id,title'])
            ->latest('id');

        $this->exporter->applyFilters($query, $filters);

        return $this->paginated($query->paginate($validated['per_page'] ?? 15));
    }

    /**
     * Export pesanan ke CSV (streaming). Filter sama seperti daftar
     * pesanan admin ditambah rentang tanggal date_from/date_to
     * (maksimal 1 tahun). Setiap export tercatat di audit log.
     */
    public function export(Request $request): StreamedResponse
    {
        $validated = $request->validate([
            'status' => ['sometimes', 'nullable', Rule::enum(OrderStatus::class)],
            'statuses' => ['sometimes', 'nullable', 'string', 'max:200'],
            'payment_method' => ['sometimes', 'nullable', Rule::enum(PaymentMethod::class)],
            'war_event_id' => ['sometimes', 'nullable', 'integer'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
            'date_from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'date_to' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ]);

        $filters = $this->exporter->normalizeFilters($validated);
        $query = $this->exporter->buildQuery($filters);

        $rowCount = (clone $query)->count();

        $filename = 'pesanan-'.(
            $filters['date_from'] !== null && $filters['date_to'] !== null
                ? $filters['date_from']->format('Y-m-d').'_sampai_'.$filters['date_to']->format('Y-m-d')
                : now()->format('Ymd-His')
        ).'.csv';

        $this->audit->record(
            $request->user(),
            'order.exported',
            Order::class,
            null,
            null,
            [
                'filename' => $filename,
                'rows' => $rowCount,
                'filters' => [
                    'status' => $filters['status'],
                    'statuses' => $filters['statuses'],
                    'payment_method' => $filters['payment_method'],
                    'war_event_id' => $filters['war_event_id'],
                    'search' => $filters['search'],
                    'date_from' => $filters['date_from']?->format('Y-m-d'),
                    'date_to' => $filters['date_to']?->format('Y-m-d'),
                ],
            ],
        );

        return response()->streamDownload(function () use ($query): void {
            $output = fopen('php://output', 'w');
            $this->exporter->streamCsv($query, $output);
            fclose($output);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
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
     * Konfirmasi lunas pesanan transfer manual: bukti yang
     * berstatus pending ditandai verified, lalu order dilunasi
     * lewat PaymentService::markAsPaid (transaksi + notifikasi
     * BuyerOrderPaid sendiri). Status bukti disimpan dalam
     * transaksi terpisah sebelum markAsPaid agar kedua transaksi
     * tidak saling mengunci baris yang sama secara bersarang.
     */
    public function confirmManualPayment(Request $request, int $id): JsonResponse
    {
        DB::transaction(function () use ($id): void {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($id)->lockForUpdate()->firstOrFail();

            $this->assertManualProofPending($locked);

            $locked->update(['manual_proof_status' => 'verified']);
        });

        $paid = $this->paymentService->markAsPaid($id);

        $this->audit->record(
            $request->user(),
            'order.manual_payment_confirmed',
            Order::class,
            $paid->id,
            ['status' => OrderStatus::PendingPayment->value, 'manual_proof_status' => 'pending'],
            [
                'status' => $paid->status->value,
                'manual_proof_status' => 'verified',
                'order_number' => $paid->order_number,
            ],
        );

        return $this->success($paid->fresh(['items', 'payment']), 'Pembayaran transfer manual dikonfirmasi lunas.');
    }

    /**
     * Tolak bukti transfer manual (mis. nominal tidak cocok /
     * bukti tidak terbaca). Order tetap pending_payment agar
     * pembeli bisa mengunggah ulang; pembeli dinotifikasi in-app.
     */
    public function rejectManualProof(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:300'],
        ]);

        $reason = isset($validated['reason']) && trim((string) $validated['reason']) !== ''
            ? trim((string) $validated['reason'])
            : null;

        $rejected = DB::transaction(function () use ($id, $reason): Order {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($id)->lockForUpdate()->firstOrFail();

            $this->assertManualProofPending($locked);

            $locked->update([
                'manual_proof_status' => 'rejected',
                'manual_proof_rejection_reason' => $reason,
            ]);

            return $locked->fresh(['items', 'payment']);
        });

        $this->audit->record(
            $request->user(),
            'order.manual_proof_rejected',
            Order::class,
            $rejected->id,
            ['manual_proof_status' => 'pending'],
            [
                'manual_proof_status' => 'rejected',
                'manual_proof_rejection_reason' => $reason,
                'order_number' => $rejected->order_number,
            ],
        );

        $this->notifications->notifyBuyerManualProofRejected($rejected);

        return $this->success($rejected, 'Bukti transfer ditolak. Pembeli diminta mengunggah ulang.');
    }

    /**
     * Order harus transfer manual yang masih menunggu pembayaran
     * dengan bukti berstatus pending. Belum ada bukti (atau bukti
     * sudah ditolak/terverifikasi) -> MANUAL_PROOF_REQUIRED.
     */
    private function assertManualProofPending(Order $order): void
    {
        if ($order->payment_method !== PaymentMethod::ManualTransfer
            || $order->status !== OrderStatus::PendingPayment) {
            throw new ApiException(
                'Pesanan ini bukan pesanan transfer manual yang menunggu pembayaran.',
                'MANUAL_PAYMENT_NOT_APPLICABLE',
                422,
            );
        }

        if ($order->manual_proof_status !== 'pending') {
            throw new ApiException(
                'Pembeli belum mengunggah bukti transfer yang menunggu konfirmasi.',
                'MANUAL_PROOF_REQUIRED',
                422,
            );
        }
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

    /**
     * Data label kirim / invoice ringkas satu pesanan untuk dicetak
     * admin. Hanya pesanan paid/processing/shipped/completed yang
     * memenuhi syarat (lihat ShippingLabelService); endpoint ini berada
     * di grup role admin/owner sehingga pembeli tidak dapat mengambil
     * label pesanan siapa pun lewat jalur ini.
     */
    /**
     * Sajikan file bukti transfer (disk privat) untuk admin/owner yang
     * memverifikasi pembayaran manual. Jalur admin terpisah dari
     * endpoint pembeli agar otorisasi peran ditegakkan middleware.
     */
    public function paymentProof(int $id): StreamedResponse
    {
        $order = Order::query()->findOrFail($id);

        $file = $order->resolvePaymentProofFile();

        if ($file === null) {
            throw new ApiException('Bukti transfer tidak ditemukan.', 'PROOF_NOT_FOUND', 404);
        }

        return Storage::disk($file['disk'])->response($file['path'], null, [
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
        ]);
    }

    public function shippingLabel(int $id): JsonResponse
    {
        $order = Order::query()->findOrFail($id);

        return $this->success($this->shippingLabels->buildLabel($order), 'Data label kirim berhasil dimuat.');
    }

    /**
     * Batch label kirim (maks. 50 pesanan): yang memenuhi syarat
     * dikembalikan sebagai label, sisanya dilaporkan per id di
     * `rejected` agar admin tahu persis mana yang tidak tercetak.
     */
    public function shippingLabels(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'order_ids' => ['required', 'array', 'min:1', 'max:50'],
            'order_ids.*' => ['required', 'integer', 'min:1'],
        ]);

        // Dedupe sambil mempertahankan urutan pilihan admin.
        $orderIds = array_values(array_unique(array_map('intval', $validated['order_ids'])));

        return $this->success($this->shippingLabels->buildLabels($orderIds), 'Data label kirim berhasil dimuat.');
    }
}
