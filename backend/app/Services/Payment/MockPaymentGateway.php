<?php

namespace App\Services\Payment;

use App\Enums\PaymentMethod;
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
                $order->total_amount,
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

    public function verifyWebhookSignature(array $payload): bool
    {
        return true;
    }
}
