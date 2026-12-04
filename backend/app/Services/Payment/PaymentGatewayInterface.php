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

    public function verifyWebhookSignature(array $payload): bool;
}
