<?php

namespace App\Services\Payment;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\Payment;
use App\Services\OrderExpirationService;
use App\Services\OrderNotificationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class PaymentService
{
    public function __construct(
        private readonly MidtransGateway $midtransGateway,
        private readonly MockPaymentGateway $mockGateway,
        private readonly OrderExpirationService $expirationService,
        private readonly OrderNotificationService $notifications,
    ) {}

    public function gateway(): PaymentGatewayInterface
    {
        $this->assertProductionGatewayConfigured();

        return config('wardrop.payment_driver', 'mock') === 'midtrans'
            ? $this->midtransGateway
            : $this->mockGateway;
    }

    /**
     * Fail-fast: driver mock tidak pernah boleh dipakai di production.
     * Charge mock membuat nomor VA/QRIS palsu dan refund mock
     * "menyelesaikan" refund tanpa memindahkan uang. Alur COD dan
     * transfer manual tidak melewati gateway(), jadi toko yang hanya
     * memakai dua metode itu tetap berjalan di production.
     */
    private function assertProductionGatewayConfigured(): void
    {
        if (app()->environment('production') && config('wardrop.payment_driver', 'mock') !== 'midtrans') {
            throw new ApiException(
                'Payment gateway belum dikonfigurasi untuk production (PAYMENT_DRIVER harus midtrans).',
                'PAYMENT_DRIVER_MISCONFIGURED',
                503,
            );
        }
    }

    /**
     * Create the payment record only. No external gateway call happens here,
     * so this is safe to run inside the checkout DB transaction.
     */
    public function createPendingForOrder(Order $order, PaymentMethod $method, ?string $bankCode = null): Payment
    {
        // Nominal record pembayaran adalah sisa sesudah saldo toko
        // dipakai (amountDue), bukan total_amount penuh.
        $amountDue = $order->amountDue();

        // Lunas penuh dengan saldo toko: tidak ada charge gateway/COD.
        // Order antrean persetujuan tetap pending (stok belum
        // di-reserve; status Paid baru diberikan saat admin approve).
        if ($amountDue === 0 && (int) $order->store_credit_used > 0) {
            $isApprovalQueue = $order->status === OrderStatus::PendingApproval;

            return Payment::create([
                'order_id' => $order->id,
                'gateway' => 'store_credit',
                'external_id' => 'SC-'.$order->order_number,
                'payment_type' => PaymentMethod::StoreCredit->value,
                'amount' => 0,
                'status' => $isApprovalQueue ? PaymentStatus::Pending : PaymentStatus::Paid,
                'paid_at' => $isApprovalQueue ? null : now(),
            ]);
        }

        if ($method === PaymentMethod::Cod) {
            return Payment::create([
                'order_id' => $order->id,
                'gateway' => 'cod',
                'external_id' => 'COD-'.$order->order_number,
                'payment_type' => PaymentMethod::Cod->value,
                'amount' => $amountDue,
                'status' => PaymentStatus::CodPending,
            ]);
        }

        // Transfer manual: tidak ada charge gateway sama sekali.
        // Pembeli mentransfer ke rekening toko lalu mengunggah bukti;
        // order menjadi Paid hanya lewat konfirmasi admin
        // (markAsPaid dari endpoint confirm-manual-payment).
        if ($method === PaymentMethod::ManualTransfer) {
            return Payment::create([
                'order_id' => $order->id,
                'gateway' => 'manual_transfer',
                'external_id' => 'MANUAL-'.$order->order_number,
                'payment_type' => PaymentMethod::ManualTransfer->value,
                'amount' => $amountDue,
                'status' => PaymentStatus::Pending,
                'expires_at' => $order->expires_at,
            ]);
        }

        // Metode gateway (QRIS/VA): gagalkan sejak di dalam transaksi
        // checkout agar order tidak terlanjur dibuat tanpa instruksi
        // pembayaran yang sah (lihat assertProductionGatewayConfigured).
        $this->assertProductionGatewayConfigured();

        return Payment::create([
            'order_id' => $order->id,
            'gateway' => config('wardrop.payment_driver', 'mock'),
            'external_id' => null,
            'payment_type' => $method->value,
            'bank_code' => $bankCode,
            'amount' => $amountDue,
            'status' => PaymentStatus::Pending,
            'expires_at' => $order->expires_at,
        ]);
    }

    /**
     * Ask the gateway for payment instructions and store them on the pending
     * payment record. Must run AFTER the checkout transaction commits so row
     * locks are never held during the external HTTP call.
     */
    public function chargePendingPayment(Order $order, PaymentMethod $method, ?string $bankCode = null): Payment
    {
        $instruction = $this->gateway()->charge($order, $method, $bankCode);

        $payment = $order->payment()->firstOrFail();
        $payment->update([
            'gateway' => $instruction['gateway'],
            'external_id' => $instruction['external_id'],
            'payment_type' => $instruction['payment_type'],
            'bank_code' => $instruction['bank_code'],
            'va_number' => $instruction['va_number'],
            'qris_string' => $instruction['qris_string'],
            'qris_url' => $instruction['qris_url'],
            'raw_webhook_payload' => $instruction['raw_payload'],
        ]);

        return $payment->fresh();
    }

    public function createForOrder(Order $order, PaymentMethod $method, ?string $bankCode = null): Payment
    {
        $payment = $this->createPendingForOrder($order, $method, $bankCode);

        if ($method === PaymentMethod::Cod || $method === PaymentMethod::ManualTransfer) {
            return $payment;
        }

        return $this->chargePendingPayment($order, $method, $bankCode);
    }

    public function handleMidtransWebhook(array $payload, bool $verifySignature = true): Order
    {
        $orderNumber = (string) ($payload['order_id'] ?? '');
        $transactionStatus = strtolower((string) ($payload['transaction_status'] ?? ''));

        Log::info('Midtrans webhook received.', [
            'order_id' => $orderNumber,
            'transaction_status' => $transactionStatus,
            'payment_type' => $payload['payment_type'] ?? null,
        ]);

        if ($verifySignature) {
            if (config('wardrop.payment_driver') === 'midtrans') {
                if (! $this->midtransGateway->verifyWebhookSignature($payload)) {
                    Log::warning('Midtrans webhook rejected: invalid signature.', ['order_id' => $orderNumber]);
                    throw new ApiException('Invalid payment signature.', 'INVALID_SIGNATURE', 403);
                }
            } elseif (! app()->environment(['local', 'testing'])) {
                // With a non-Midtrans (mock) driver there is no signature to
                // verify, so an unsigned webhook must never be able to mark
                // orders paid outside local/testing. A production deploy
                // that forgot PAYMENT_DRIVER=midtrans would otherwise let
                // any buyer settle their own order for free.
                Log::warning('Midtrans webhook rejected: payment driver is not midtrans outside local/testing.', ['order_id' => $orderNumber]);
                throw new ApiException('Invalid payment signature.', 'INVALID_SIGNATURE', 403);
            }
        }

        $fraudStatus = strtolower((string) ($payload['fraud_status'] ?? 'accept'));

        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();

        // Notifikasi refund gateway: diteruskan ke RefundService yang
        // menangani secara idempoten (signature sudah diverifikasi di
        // atas dengan pola yang sama seperti webhook pembayaran).
        // Di-resolve lazy lewat app() agar tidak ada dependensi
        // melingkar PaymentService <-> RefundService.
        if (in_array($transactionStatus, ['refund', 'partial_refund'], true)) {
            return app(\App\Services\RefundService::class)->handleGatewayRefundWebhook($order, $payload);
        }

        if (in_array($transactionStatus, ['settlement', 'capture'], true) && $fraudStatus === 'accept') {
            $this->assertWebhookAmountMatches($order, $payload);

            return $this->markAsPaid($order->id, $payload);
        }

        if ($transactionStatus === 'expire') {
            return $this->expirationService->releaseOrder($order->id, OrderStatus::Expired, $payload, force: true) ?? $order;
        }

        if (in_array($transactionStatus, ['cancel', 'deny'], true)) {
            // A cancel/deny notification must only release an order that is
            // still awaiting payment. Webhooks can arrive out of order or
            // be replayed; without this guard a late cancel after
            // settlement would cancel a PAID order and restore its stock
            // (double-sell) even though the money was received.
            if ($order->status !== OrderStatus::PendingPayment) {
                return $order->fresh(['items', 'payment']);
            }

            return $this->expirationService->releaseOrder($order->id, OrderStatus::Cancelled, $payload, force: true) ?? $order;
        }

        return $order->fresh(['items', 'payment']);
    }

    /**
     * A settlement webhook must pay exactly the amount due (order total
     * minus store credit used). Anything else is rejected so a tampered
     * or mismatched notification can never mark an order as paid.
     */
    private function assertWebhookAmountMatches(Order $order, array $payload): void
    {
        $grossAmount = $payload['gross_amount'] ?? null;

        if ($grossAmount === null || ! is_numeric($grossAmount)) {
            Log::warning('Midtrans webhook rejected: amount missing.', ['order_id' => $order->order_number]);
            throw new ApiException('Nominal pembayaran tidak ditemukan pada notifikasi.', 'AMOUNT_MISSING', 422);
        }

        if ((int) round((float) $grossAmount) !== $order->amountDue()) {
            Log::warning('Midtrans webhook rejected: amount mismatch.', [
                'order_id' => $order->order_number,
                'expected' => $order->amountDue(),
                'received' => (int) round((float) $grossAmount),
            ]);
            throw new ApiException('Nominal pembayaran tidak sesuai dengan total pesanan.', 'AMOUNT_MISMATCH', 422);
        }
    }

    public function markAsPaid(int $orderId, ?array $webhookPayload = null): Order
    {
        // Ditandai di dalam transaksi (di bawah row lock) hanya bila
        // transisi ke Paid benar-benar terjadi pada panggilan ini, agar
        // webhook yang di-replay tidak mengirim notifikasi ganda.
        $transitioned = false;

        $order = DB::transaction(function () use ($orderId, $webhookPayload, &$transitioned): Order {
            /** @var Order $order */
            $order = Order::query()->with('payment')->whereKey($orderId)->lockForUpdate()->firstOrFail();

            if (in_array($order->status, [OrderStatus::Paid, OrderStatus::Processing, OrderStatus::Shipped, OrderStatus::Completed], true)) {
                return $order->fresh(['items', 'payment']);
            }

            // Order antrean persetujuan belum punya charge gateway; tidak
            // boleh ditandai lunas lewat webhook/simulasi sebelum admin
            // approve (approve-lah yang me-reserve stok + membuat charge).
            if ($order->status === OrderStatus::PendingApproval) {
                throw new ApiException(
                    'Pesanan masih menunggu persetujuan admin dan belum dapat dibayar.',
                    'ORDER_PENDING_APPROVAL',
                    409,
                );
            }

            if (in_array($order->status, [OrderStatus::Expired, OrderStatus::Cancelled, OrderStatus::Rejected], true)) {
                throw new ApiException(
                    'Pesanan sudah kedaluwarsa atau dibatalkan sebelumnya.',
                    'ORDER_ALREADY_CLOSED',
                    409,
                );
            }

            $now = now();
            $order->update([
                'status' => OrderStatus::Paid,
                'paid_at' => $now,
            ]);

            if ($order->payment) {
                $order->payment->update([
                    'status' => PaymentStatus::Paid,
                    'paid_at' => $now,
                    'raw_webhook_payload' => $webhookPayload ?? $order->payment->raw_webhook_payload,
                ]);
            }

            $transitioned = true;

            return $order->fresh(['items', 'payment']);
        });

        if ($transitioned) {
            $this->notifications->notifyBuyerPaid($order);
        }

        return $order;
    }
}
