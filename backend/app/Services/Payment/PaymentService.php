<?php

namespace App\Services\Payment;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\Payment;
use App\Services\OrderExpirationService;
use Illuminate\Support\Facades\DB;

class PaymentService
{
    public function __construct(
        private readonly MidtransGateway $midtransGateway,
        private readonly MockPaymentGateway $mockGateway,
        private readonly OrderExpirationService $expirationService,
    ) {}

    public function gateway(): PaymentGatewayInterface
    {
        return config('wardrop.payment_driver', 'mock') === 'midtrans'
            ? $this->midtransGateway
            : $this->mockGateway;
    }

    public function createForOrder(Order $order, PaymentMethod $method, ?string $bankCode = null): Payment
    {
        if ($method === PaymentMethod::Cod) {
            return Payment::create([
                'order_id' => $order->id,
                'gateway' => 'cod',
                'external_id' => 'COD-'.$order->order_number,
                'payment_type' => PaymentMethod::Cod->value,
                'amount' => $order->total_amount,
                'status' => PaymentStatus::CodPending,
            ]);
        }

        $instruction = $this->gateway()->charge($order, $method, $bankCode);

        return Payment::create([
            'order_id' => $order->id,
            'gateway' => $instruction['gateway'],
            'external_id' => $instruction['external_id'],
            'payment_type' => $instruction['payment_type'],
            'bank_code' => $instruction['bank_code'],
            'va_number' => $instruction['va_number'],
            'qris_string' => $instruction['qris_string'],
            'qris_url' => $instruction['qris_url'],
            'amount' => $order->total_amount,
            'status' => PaymentStatus::Pending,
            'raw_webhook_payload' => $instruction['raw_payload'],
            'expires_at' => $order->expires_at,
        ]);
    }

    public function handleMidtransWebhook(array $payload, bool $verifySignature = true): Order
    {
        if ($verifySignature && config('wardrop.payment_driver') === 'midtrans') {
            if (! $this->midtransGateway->verifyWebhookSignature($payload)) {
                throw new ApiException('Invalid payment signature.', 'INVALID_SIGNATURE', 403);
            }
        }

        $orderNumber = (string) ($payload['order_id'] ?? '');
        $transactionStatus = strtolower((string) ($payload['transaction_status'] ?? ''));
        $fraudStatus = strtolower((string) ($payload['fraud_status'] ?? 'accept'));

        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();

        if (in_array($transactionStatus, ['settlement', 'capture'], true) && $fraudStatus === 'accept') {
            return $this->markAsPaid($order->id, $payload);
        }

        if ($transactionStatus === 'expire') {
            return $this->expirationService->releaseOrder($order->id, OrderStatus::Expired, $payload, force: true) ?? $order;
        }

        if (in_array($transactionStatus, ['cancel', 'deny'], true)) {
            return $this->expirationService->releaseOrder($order->id, OrderStatus::Cancelled, $payload, force: true) ?? $order;
        }

        return $order->fresh(['items', 'payment']);
    }

    public function markAsPaid(int $orderId, ?array $webhookPayload = null): Order
    {
        return DB::transaction(function () use ($orderId, $webhookPayload): Order {
            /** @var Order $order */
            $order = Order::query()->with('payment')->whereKey($orderId)->lockForUpdate()->firstOrFail();

            if (in_array($order->status, [OrderStatus::Paid, OrderStatus::Processing, OrderStatus::Shipped, OrderStatus::Completed], true)) {
                return $order->fresh(['items', 'payment']);
            }

            if (in_array($order->status, [OrderStatus::Expired, OrderStatus::Cancelled], true)) {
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

            return $order->fresh(['items', 'payment']);
        });
    }
}
