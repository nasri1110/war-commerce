<?php

namespace App\Services\Payment;

use App\Enums\PaymentMethod;
use App\Exceptions\ApiException;
use App\Models\Order;
use Illuminate\Support\Facades\Http;

class MidtransGateway implements PaymentGatewayInterface
{
    public function charge(Order $order, PaymentMethod $method, ?string $bankCode = null): array
    {
        $serverKey = (string) config('wardrop.midtrans.server_key');
        if ($serverKey === '') {
            throw new ApiException('MIDTRANS_SERVER_KEY belum dikonfigurasi.', 'PAYMENT_CONFIG_ERROR', 500);
        }

        $body = [
            'transaction_details' => [
                'order_id' => $order->order_number,
                'gross_amount' => $order->total_amount,
            ],
            'customer_details' => [
                'first_name' => $order->shipping_address_snapshot['recipient_name'] ?? 'Customer',
                'phone' => $order->shipping_address_snapshot['phone'] ?? '',
            ],
            'custom_expiry' => [
                'order_time' => $order->created_at->format('Y-m-d H:i:s O'),
                'expiry_duration' => $order->expires_at
                    ? max(1, (int) now()->diffInMinutes($order->expires_at))
                    : 15,
                'unit' => 'minute',
            ],
        ];

        if ($method === PaymentMethod::Qris) {
            $body['payment_type'] = 'qris';
            $body['qris'] = ['acquirer' => 'gopay'];
        } elseif ($method === PaymentMethod::Va) {
            $bank = strtolower((string) $bankCode);
            if ($bank === 'mandiri') {
                $body['payment_type'] = 'echannel';
                $body['echannel'] = [
                    'bill_info1' => 'WarDrop Payment:',
                    'bill_info2' => $order->order_number,
                ];
            } elseif ($bank === 'permata') {
                $body['payment_type'] = 'permata';
            } else {
                $body['payment_type'] = 'bank_transfer';
                $body['bank_transfer'] = ['bank' => $bank];
            }
        }

        $response = Http::withBasicAuth($serverKey, '')
            ->acceptJson()
            ->timeout(12)
            ->post(config('wardrop.midtrans.api_url').'/charge', $body);

        if (! $response->successful()) {
            throw new ApiException(
                'Gagal membuat transaksi pembayaran ke Midtrans.',
                'PAYMENT_GATEWAY_ERROR',
                502,
            );
        }

        $data = $response->json();
        if (($data['status_code'] ?? '') !== '201' && ($data['status_code'] ?? '') !== '200') {
            throw new ApiException(
                $data['status_message'] ?? 'Midtrans menolak pembuatan pembayaran.',
                'PAYMENT_GATEWAY_REJECTED',
                502,
            );
        }

        $vaNumber = $data['va_numbers'][0]['va_number']
            ?? $data['permata_va_number']
            ?? ($data['bill_key'] ?? null ? ($data['biller_code'].'-'.$data['bill_key']) : null);

        $qrisUrl = null;
        foreach ($data['actions'] ?? [] as $action) {
            if (($action['name'] ?? '') === 'generate-qr-code') {
                $qrisUrl = $action['url'] ?? null;
                break;
            }
        }

        return [
            'gateway' => 'midtrans',
            'external_id' => (string) ($data['transaction_id'] ?? $order->order_number),
            'payment_type' => $method->value,
            'bank_code' => $bankCode ? strtolower($bankCode) : null,
            'va_number' => $vaNumber,
            'qris_string' => $data['qr_string'] ?? null,
            'qris_url' => $qrisUrl,
            'raw_payload' => $data,
        ];
    }

    public function verifyWebhookSignature(array $payload): bool
    {
        $serverKey = (string) config('wardrop.midtrans.server_key');
        $orderId = (string) ($payload['order_id'] ?? '');
        $statusCode = (string) ($payload['status_code'] ?? '');
        $grossAmount = (string) ($payload['gross_amount'] ?? '');
        $signatureKey = (string) ($payload['signature_key'] ?? '');

        if ($serverKey === '' || $orderId === '' || $signatureKey === '') {
            return false;
        }

        $expected = hash('sha512', $orderId.$statusCode.$grossAmount.$serverKey);

        return hash_equals($expected, $signatureKey);
    }
}
