<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\RefundMethod;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\AuditLogService;
use App\Services\OrderNotificationService;
use App\Services\Payment\PaymentService;
use App\Services\RefundService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class OrderController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly PaymentService $paymentService,
        private readonly RefundService $refundService,
        private readonly AuditLogService $audit,
        private readonly OrderNotificationService $notifications,
    ) {}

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

        // Timeline pelacakan untuk pembeli: riwayat transisi status
        // terurut kronologis. Field lama tidak berubah; tracking_number,
        // courier_code, dan courier_service adalah kolom order yang
        // memang sudah ikut terkirim.
        $timeline = $order->statusHistories()
            ->get()
            ->map(fn ($history): array => [
                'status' => $history->status instanceof OrderStatus
                    ? $history->status->value
                    : (string) $history->status,
                'at' => $history->created_at?->toISOString(),
            ])
            ->values()
            ->all();

        // Order lama yang somehow belum punya riwayat (mis. dibuat lewat
        // jalur non-Eloquent sebelum backfill berjalan) tetap mendapat
        // timeline dari kolom timestamp yang tersimpan.
        if ($timeline === []) {
            $timeline = $this->fallbackTimeline($order);
        }

        $order->setAttribute('timeline', $timeline);

        return $this->success($order);
    }

    /**
     * Timeline cadangan dari kolom timestamp order, dipakai hanya bila
     * order belum punya baris order_status_histories sama sekali.
     *
     * @return list<array{status: string, at: string|null}>
     */
    private function fallbackTimeline(Order $order): array
    {
        // Status awal diturunkan seperti di CheckoutService: antrean
        // persetujuan (termasuk yang akhirnya ditolak) mulai dari
        // pending_approval, COD langsung processing, sisanya
        // pending_payment.
        $initial = match (true) {
            in_array($order->status, [OrderStatus::PendingApproval, OrderStatus::Rejected], true) => OrderStatus::PendingApproval,
            $order->payment_method?->value === 'cod' => OrderStatus::Processing,
            default => OrderStatus::PendingPayment,
        };

        $entries = [
            ['status' => $initial->value, 'at' => $order->created_at?->toISOString()],
        ];

        if ($order->paid_at !== null) {
            $entries[] = ['status' => OrderStatus::Paid->value, 'at' => $order->paid_at->toISOString()];
        }
        if ($order->shipped_at !== null) {
            $entries[] = ['status' => OrderStatus::Shipped->value, 'at' => $order->shipped_at->toISOString()];
        }
        if ($order->completed_at !== null) {
            $entries[] = ['status' => OrderStatus::Completed->value, 'at' => $order->completed_at->toISOString()];
        }
        if ($order->cancelled_at !== null) {
            $entries[] = ['status' => OrderStatus::Cancelled->value, 'at' => $order->cancelled_at->toISOString()];
        }

        if (in_array($order->status, [OrderStatus::Expired, OrderStatus::Rejected, OrderStatus::Cancelled], true)
            && ! in_array($order->status->value, array_column($entries, 'status'), true)) {
            $entries[] = ['status' => $order->status->value, 'at' => $order->updated_at?->toISOString()];
        }

        usort($entries, fn (array $a, array $b): int => strcmp((string) $a['at'], (string) $b['at']));

        return array_values(array_filter(
            $entries,
            fn (array $entry, int $index): bool => $index === 0 || $entry['status'] !== $entries[$index - 1]['status'],
            ARRAY_FILTER_USE_BOTH,
        ));
    }

    /**
     * Pembeli mengisi rekening tujuan refund untuk order sendiri
     * (VA, atau COD/transfer manual yang memilih jalur transfer
     * manual). Nomor rekening hanya tampil termasking (****1234)
     * pada respons API.
     */
    public function refundAccount(Request $request, string $orderNumber): JsonResponse
    {
        $validated = $request->validate([
            'bank' => ['required', 'string', 'max:50'],
            'account_number' => ['required', 'string', 'regex:/^[0-9][0-9\s-]{4,28}[0-9]$/'],
            'account_name' => ['required', 'string', 'min:3', 'max:100'],
        ]);

        $order = $request->user()
            ->orders()
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        $updated = $this->refundService->submitRefundAccount($request->user(), $order, $validated);

        return $this->success($updated, 'Rekening tujuan refund disimpan.');
    }

    /**
     * Pembeli COD / transfer manual memilih jalur refund sebelum
     * admin memproses: manual_transfer (ke rekening) atau
     * store_credit (saldo toko).
     */
    public function refundChoice(Request $request, string $orderNumber): JsonResponse
    {
        $validated = $request->validate([
            'choice' => ['required', 'string', Rule::in([
                RefundMethod::ManualTransfer->value,
                RefundMethod::StoreCredit->value,
            ])],
        ]);

        $order = $request->user()
            ->orders()
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        $updated = $this->refundService->submitRefundChoice(
            $request->user(),
            $order,
            RefundMethod::from($validated['choice']),
        );

        return $this->success($updated, 'Pilihan jalur refund disimpan.');
    }

    /**
     * Pembeli mengunggah bukti transfer untuk order transfer manual
     * miliknya. Hanya order manual_transfer yang masih
     * pending_payment; unggahan ulang mengganti file lama dan
     * mengembalikan status bukti ke pending (termasuk setelah
     * bukti sebelumnya ditolak admin).
     */
    public function uploadPaymentProof(Request $request, string $orderNumber): JsonResponse
    {
        $validated = $request->validate([
            'proof' => ['required', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $order = $request->user()
            ->orders()
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        $this->assertManualProofUploadable($order);

        // Bukti transfer memuat data perbankan pengirim: simpan di disk
        // privat ('local'), bukan disk public. File hanya bisa dibuka
        // lewat endpoint terautentikasi paymentProof() di bawah.
        $path = $validated['proof']->store('payment-proofs', 'local');

        // Disk dikonfigurasi throw=false: kegagalan tulis kembali
        // sebagai false (pola upload gambar produk).
        if ($path === false) {
            throw new ApiException('Gagal menyimpan bukti transfer. Silakan coba lagi.', 'UPLOAD_FAILED', 500);
        }

        $oldPath = null;

        try {
            $updated = DB::transaction(function () use ($order, $path, &$oldPath): Order {
                /** @var Order $locked */
                $locked = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();

                // Cek ulang di dalam lock: order bisa saja baru
                // kedaluwarsa/dikonfirmasi di antara cek awal dan
                // penyimpanan file.
                $this->assertManualProofUploadable($locked);

                $oldPath = $locked->manual_proof_path;

                $locked->update([
                    'manual_proof_path' => $path,
                    'manual_proof_status' => 'pending',
                    'manual_proof_uploaded_at' => now(),
                    'manual_proof_rejection_reason' => null,
                ]);

                return $locked->fresh(['items', 'payment']);
            });
        } catch (\Throwable $e) {
            // Transaksi gagal: file baru tidak boleh yatim di disk.
            Storage::disk('local')->delete($path);

            throw $e;
        }

        // Ganti bukti: hapus file lama setelah transaksi commit. File
        // lama bisa berada di disk public (sebelum pemindahan ke disk
        // privat), jadi bersihkan keduanya.
        if (is_string($oldPath) && $oldPath !== '' && $oldPath !== $path) {
            Storage::disk('local')->delete($oldPath);
            Storage::disk('public')->delete($oldPath);
        }

        $this->audit->record(
            $request->user(),
            'order.manual_proof_uploaded',
            Order::class,
            $updated->id,
            null,
            [
                'order_number' => $updated->order_number,
                'manual_proof_path' => $path,
                'manual_proof_status' => 'pending',
            ],
        );

        // Beri tahu admin + owner ada bukti menunggu konfirmasi.
        // Kegagalan notifikasi ditelan OrderNotificationService.
        $this->notifications->notifyAdminsManualProofUploaded($updated);

        return $this->success($updated, 'Bukti transfer berhasil diunggah. Menunggu konfirmasi admin.');
    }

    /**
     * Sajikan file bukti transfer untuk pemilik order. File berada di
     * disk privat; endpoint ini satu-satunya jalur pembeli membukanya
     * (order milik user lain menghasilkan 404 seperti endpoint lain).
     */
    public function paymentProof(Request $request, string $orderNumber): \Symfony\Component\HttpFoundation\StreamedResponse
    {
        $order = $request->user()
            ->orders()
            ->where('order_number', $orderNumber)
            ->firstOrFail();

        $file = $order->resolvePaymentProofFile();

        if ($file === null) {
            throw new ApiException('Bukti transfer tidak ditemukan.', 'PROOF_NOT_FOUND', 404);
        }

        return Storage::disk($file['disk'])->response($file['path'], null, [
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
        ]);
    }

    private function assertManualProofUploadable(Order $order): void
    {
        if ($order->payment_method !== PaymentMethod::ManualTransfer
            || $order->status !== OrderStatus::PendingPayment) {
            throw new ApiException(
                'Bukti transfer hanya dapat diunggah untuk pesanan transfer manual yang masih menunggu pembayaran.',
                'MANUAL_PROOF_NOT_ALLOWED',
                422,
            );
        }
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

        // Transfer manual tidak boleh dilunasi lewat simulasi:
        // pelunasan wajib lewat unggah bukti + konfirmasi admin.
        if ($order->payment_method === PaymentMethod::ManualTransfer) {
            throw new ApiException(
                'Pesanan transfer manual hanya dapat dilunasi lewat konfirmasi admin setelah bukti transfer diunggah.',
                'MANUAL_PAYMENT_CONFIRMATION_REQUIRED',
                422,
            );
        }

        $updated = $this->paymentService->markAsPaid($order->id, [
            'simulated_by_user_id' => $request->user()->id,
            'transaction_status' => 'settlement',
        ]);

        return $this->success($updated, 'Pembayaran berhasil disimulasikan sebagai Lunas.');
    }
}
