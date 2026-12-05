<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Services\CheckoutService;
use App\Services\TurnstileService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class CheckoutController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly CheckoutService $checkoutService,
        private readonly TurnstileService $turnstileService,
    ) {}

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'address_id' => ['required', 'integer'],
            // store_credit bukan pilihan input pembeli: ia hanya ditulis
            // server bila saldo menutup penuh total (use_store_credit).
            'payment_method' => ['required', 'string', Rule::in([
                PaymentMethod::Qris->value,
                PaymentMethod::Va->value,
                PaymentMethod::Cod->value,
                PaymentMethod::ManualTransfer->value,
            ])],
            'bank_code' => ['required_if:payment_method,va', 'nullable', 'string', Rule::in(config('wardrop.supported_va_banks', []))],
            'courier_code' => ['required', 'string', 'max:30'],
            'courier_service' => ['required', 'string', 'max:50'],
            'notes' => ['nullable', 'string', 'max:300'],
            'cart_item_ids' => ['nullable', 'array'],
            'cart_item_ids.*' => ['integer'],
            'coupon_code' => ['nullable', 'string', 'max:50'],
            'use_store_credit' => ['sometimes', 'boolean'],
            'turnstile_token' => ['nullable', 'string', 'max:2048'],
        ]);

        // Anti-bot: token Turnstile diverifikasi sebelum order dibuat.
        // Secret kosong = nonaktif (dev); token tidak valid = 422
        // CAPTCHA_FAILED; API Cloudflare gangguan = 503 CAPTCHA_UNAVAILABLE.
        $turnstile = $this->turnstileService->verify($validated['turnstile_token'] ?? null, $request->ip());
        if ($turnstile['status'] === TurnstileService::STATUS_REJECTED) {
            return $this->error(
                'Verifikasi keamanan gagal. Selesaikan verifikasi lalu coba lagi.',
                'CAPTCHA_FAILED',
                422,
                ['turnstile_token' => $turnstile['error_codes']],
            );
        }
        if ($turnstile['status'] === TurnstileService::STATUS_UNAVAILABLE) {
            return $this->error(
                'Verifikasi keamanan sedang tidak tersedia. Coba lagi beberapa saat.',
                'CAPTCHA_UNAVAILABLE',
                503,
            );
        }

        $order = $this->checkoutService->checkout(
            user: $request->user(),
            addressId: (int) $validated['address_id'],
            paymentMethod: PaymentMethod::from($validated['payment_method']),
            courierCode: $validated['courier_code'],
            courierService: $validated['courier_service'],
            bankCode: $validated['bank_code'] ?? null,
            notes: $validated['notes'] ?? null,
            cartItemIds: $validated['cart_item_ids'] ?? null,
            idempotencyKey: $request->header('Idempotency-Key'),
            couponCode: $validated['coupon_code'] ?? null,
            useStoreCredit: (bool) ($validated['use_store_credit'] ?? false),
        );

        $message = $order->status === \App\Enums\OrderStatus::PendingApproval
            ? 'Anda masuk antrean persetujuan admin. Instruksi pembayaran muncul setelah pesanan disetujui.'
            : 'Pesanan berhasil dibuat.';

        return $this->created($order, $message);
    }
}
