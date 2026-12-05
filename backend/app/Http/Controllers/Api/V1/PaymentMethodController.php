<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\StoreSettingService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;

/**
 * Daftar metode pembayaran yang aktif + rekening tujuan transfer
 * manual untuk ditampilkan di halaman checkout. Publik (tanpa
 * auth) agar frontend bisa me-render pilihan pembayaran sebelum
 * pembeli login. manual_bank selalu dikembalikan (string kosong
 * bila owner belum mengisinya di pengaturan).
 */
class PaymentMethodController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly StoreSettingService $settings) {}

    public function index(): JsonResponse
    {
        return $this->success([
            'methods' => [
                'qris' => (bool) $this->settings->get('payment_qris_enabled', true),
                'va' => (bool) $this->settings->get('payment_va_enabled', true),
                'manual_transfer' => (bool) $this->settings->get('payment_manual_transfer_enabled', true),
                'cod' => (bool) $this->settings->get('payment_cod_enabled', true),
            ],
            'manual_bank' => [
                'bank_name' => (string) $this->settings->get('manual_bank_name', ''),
                'account_number' => (string) $this->settings->get('manual_bank_account_number', ''),
                'account_holder' => (string) $this->settings->get('manual_bank_account_holder', ''),
            ],
        ]);
    }
}
