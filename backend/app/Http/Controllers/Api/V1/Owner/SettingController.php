<?php

namespace App\Http\Controllers\Api\V1\Owner;

use App\Http\Controllers\Controller;
use App\Services\AuditLogService;
use App\Services\StoreSettingService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SettingController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly StoreSettingService $settings,
        private readonly AuditLogService $audit,
    ) {}

    public function index(): JsonResponse
    {
        return $this->success($this->settings->all());
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'store_name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'store_address' => ['sometimes', 'nullable', 'string', 'max:500'],
            'payment_timeout_minutes' => ['sometimes', 'integer', 'min:3', 'max:120'],
            'payment_qris_enabled' => ['sometimes', 'boolean'],
            'payment_va_enabled' => ['sometimes', 'boolean'],
            'payment_manual_transfer_enabled' => ['sometimes', 'boolean'],
            'payment_cod_enabled' => ['sometimes', 'boolean'],
            'manual_bank_name' => ['sometimes', 'nullable', 'string', 'max:100'],
            'manual_bank_account_number' => ['sometimes', 'nullable', 'string', 'max:50'],
            'manual_bank_account_holder' => ['sometimes', 'nullable', 'string', 'max:100'],
            'manual_transfer_timeout_minutes' => ['sometimes', 'integer', 'min:5', 'max:10080'],
            'cod_enabled_global' => ['sometimes', 'boolean'],
            'cod_allowed_during_war' => ['sometimes', 'boolean'],
            'require_phone_verification_for_war' => ['sometimes', 'boolean'],
            'cod_max_amount' => ['sometimes', 'integer', 'min:50000', 'max:10000000'],
            'service_fee_qris_percent' => ['sometimes', 'numeric', 'min:0', 'max:5'],
            'service_fee_va_flat' => ['sometimes', 'integer', 'min:0', 'max:25000'],
            'default_shipping_flat_rate' => ['sometimes', 'integer', 'min:5000', 'max:100000'],
            // 0 berarti peringatan stok menipis nonaktif.
            'low_stock_threshold' => ['sometimes', 'integer', 'min:0', 'max:1000'],
        ]);

        $old = $this->settings->all();
        $updated = $this->settings->updateMany($validated);

        $this->audit->record($request->user(), 'owner.settings_updated', 'store_settings', null, $old, $updated);

        return $this->success($updated, 'Pengaturan toko berhasil disimpan.');
    }
}
