<?php

namespace App\Services\Payment;

use App\Enums\PaymentMethod;
use App\Exceptions\ApiException;
use App\Models\Order;
use Illuminate\Support\Str;

class MockPaymentGateway implements PaymentGatewayInterface
{
    public function charge(Order $order, PaymentMethod $method, ?string $bankCode = null): array
    {
        $externalId = 'MOCK-'.strtoupper(Str::random(12));

        if ($method === PaymentMethod::Qris) {
            $qrisString = sprintf(
                '00020101021226590014ID.WARDROP.WWW0215%s520454995303360540%d5802ID5907WARDROP6007JAKARTA6304MOCK',
                $order->order_number,
                $order->amountDue(),
            );

            return [
                'gateway' => 'mock',
                'external_id' => $externalId,
                'payment_type' => PaymentMethod::Qris->value,
                'bank_code' => null,
                'va_number' => null,
                'qris_string' => $qrisString,
                'qris_url' => null,
                'raw_payload' => ['mode' => 'mock', 'order_number' => $order->order_number],
            ];
        }

        $bank = strtolower($bankCode ?: 'bca');
        $prefixMap = [
            'bca' => '3901',
            'bni' => '8808',
            'bri' => '1280',
            'mandiri' => '89508',
            'permata' => '8528',
        ];
        $prefix = $prefixMap[$bank] ?? '8800';
        $vaNumber = $prefix.str_pad((string) random_int(10000000, 99999999), 10, '0', STR_PAD_LEFT);

        return [
            'gateway' => 'mock',
            'external_id' => $externalId,
            'payment_type' => PaymentMethod::Va->value,
            'bank_code' => $bank,
            'va_number' => $vaNumber,
            'qris_string' => null,
            'qris_url' => null,
            'raw_payload' => ['mode' => 'mock', 'bank' => $bank],
        ];
    }

    public function refund(Order $order, int $amount, ?array $bankAccount = null): array
    {
        // Pemicu kegagalan untuk QA/test jalur failed + retry admin:
        // set config wardrop.mock_refund_should_fail = true (env
        // MOCK_REFUND_SHOULD_FAIL). Default sukses.
        if ((bool) config('wardrop.mock_refund_should_fail', false)) {
            throw new ApiException(
                'Refund gagal diproses gateway (simulasi mock).',
                'REFUND_GATEWAY_ERROR',
                502,
            );
        }

        return [
            'gateway' => 'mock',
            'refund_id' => 'MOCK-REF-'.strtoupper(Str::random(12)),
            'status' => 'completed',
            'raw_payload' => [
                'mode' => 'mock',
                'order_number' => $order->order_number,
                'amount' => $amount,
                'has_bank_account' => $bankAccount !== null,
            ],
        ];
    }

    public function verifyWebhookSignature(array $payload): bool
    {
        return true;
    }
}
