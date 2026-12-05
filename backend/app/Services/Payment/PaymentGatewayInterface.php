<?php

namespace App\Services\Payment;

use App\Enums\PaymentMethod;
use App\Models\Order;

interface PaymentGatewayInterface
{
    /**
     * Charge an order and return normalized payment instruction fields.
     *
     * @return array{
     *   gateway: string,
     *   external_id: string,
     *   payment_type: string,
     *   bank_code: ?string,
     *   va_number: ?string,
     *   qris_string: ?string,
     *   qris_url: ?string,
     *   raw_payload: array
     * }
     */
    public function charge(Order $order, PaymentMethod $method, ?string $bankCode = null): array;

    /**
     * Refund an order through the gateway.
     *
     * @param  array{bank: string, account_number: string, account_name: string}|null  $bankAccount
     *         Rekening tujuan pembeli; wajib untuk refund VA, null untuk
     *         QRIS (dana kembali ke sumber asal).
     * @return array{
     *   gateway: string,
     *   refund_id: string,
     *   status: string,
     *   raw_payload: array
     * }
     *
     * @throws \App\Exceptions\ApiException bila gateway menolak/gagal.
     */
    public function refund(Order $order, int $amount, ?array $bankAccount = null): array;

    public function verifyWebhookSignature(array $payload): bool;
}
