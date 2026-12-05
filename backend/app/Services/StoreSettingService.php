<?php

namespace App\Services;

use App\Models\StoreSetting;
use Illuminate\Support\Facades\Cache;

class StoreSettingService
{
    private const CACHE_KEY = 'wardrop:store_settings';

    public const DEFAULTS = [
        'store_name' => ['value' => 'WarDrop', 'type' => 'string', 'description' => 'Nama toko yang tampil sebagai pengirim pada label kirim'],
        'store_address' => ['value' => '', 'type' => 'string', 'description' => 'Alamat toko yang tampil sebagai pengirim pada label kirim'],
        'payment_timeout_minutes' => ['value' => '15', 'type' => 'integer', 'description' => 'Batas waktu bayar QRIS/VA dalam menit'],
        // Saklar per metode pembayaran (GET /payment-methods + gerbang
        // checkout). payment_cod_enabled melengkapi cod_enabled_global
        // yang sudah ada; keduanya harus aktif agar COD bisa dipakai.
        'payment_qris_enabled' => ['value' => 'true', 'type' => 'boolean', 'description' => 'Aktifkan metode pembayaran QRIS'],
        'payment_va_enabled' => ['value' => 'true', 'type' => 'boolean', 'description' => 'Aktifkan metode pembayaran Virtual Account'],
        'payment_manual_transfer_enabled' => ['value' => 'true', 'type' => 'boolean', 'description' => 'Aktifkan metode pembayaran transfer manual'],
        'payment_cod_enabled' => ['value' => 'true', 'type' => 'boolean', 'description' => 'Aktifkan metode pembayaran COD'],
        'manual_bank_name' => ['value' => '', 'type' => 'string', 'description' => 'Nama bank tujuan transfer manual'],
        'manual_bank_account_number' => ['value' => '', 'type' => 'string', 'description' => 'Nomor rekening tujuan transfer manual'],
        'manual_bank_account_holder' => ['value' => '', 'type' => 'string', 'description' => 'Nama pemilik rekening tujuan transfer manual'],
        'manual_transfer_timeout_minutes' => ['value' => '1440', 'type' => 'integer', 'description' => 'Batas waktu bayar transfer manual dalam menit'],
        'cod_enabled_global' => ['value' => 'true', 'type' => 'boolean', 'description' => 'Aktifkan metode COD secara global'],
        'cod_allowed_during_war' => ['value' => 'false', 'type' => 'boolean', 'description' => 'Izinkan COD untuk pembelian item event war'],
        'require_phone_verification_for_war' => ['value' => 'false', 'type' => 'boolean', 'description' => 'Wajibkan verifikasi nomor HP (OTP) sebelum checkout item war'],
        'cod_max_amount' => ['value' => '500000', 'type' => 'integer', 'description' => 'Maksimal total belanja (Rupiah) untuk COD'],
        'service_fee_qris_percent' => ['value' => '0.7', 'type' => 'float', 'description' => 'Biaya layanan QRIS (%)'],
        'service_fee_va_flat' => ['value' => '4500', 'type' => 'integer', 'description' => 'Biaya layanan Virtual Account (Rupiah flat)'],
        'default_shipping_flat_rate' => ['value' => '18000', 'type' => 'integer', 'description' => 'Tarif dasar ongkos kirim per kg'],
        // Ambang peringatan stok menipis per varian. 0 berarti
        // peringatan nonaktif (tidak ada notifikasi stok menipis).
        'low_stock_threshold' => ['value' => '5', 'type' => 'integer', 'description' => 'Ambang peringatan stok menipis per varian (0 = nonaktif)'],
    ];

    public function all(): array
    {
        return Cache::remember(self::CACHE_KEY, now()->addMinutes(5), function (): array {
            $rows = StoreSetting::query()->get()->keyBy('key');
            $result = [];

            foreach (self::DEFAULTS as $key => $meta) {
                $row = $rows->get($key);
                $raw = $row?->value ?? $meta['value'];
                $type = $row?->type ?? $meta['type'];
                $result[$key] = $this->castValue($raw, $type);
            }

            return $result;
        });
    }

    public function get(string $key, mixed $default = null): mixed
    {
        $all = $this->all();

        return $all[$key] ?? $default;
    }

    public function updateMany(array $settings): array
    {
        foreach ($settings as $key => $value) {
            if (! array_key_exists($key, self::DEFAULTS)) {
                continue;
            }

            $type = self::DEFAULTS[$key]['type'];
            $serialized = $type === 'boolean'
                ? ($value ? 'true' : 'false')
                : (string) $value;

            StoreSetting::query()->updateOrCreate(
                ['key' => $key],
                [
                    'value' => $serialized,
                    'type' => $type,
                    'description' => self::DEFAULTS[$key]['description'],
                ],
            );
        }

        Cache::forget(self::CACHE_KEY);

        return $this->all();
    }

    private function castValue(string $raw, string $type): mixed
    {
        return match ($type) {
            'integer' => (int) $raw,
            'float' => (float) $raw,
            'boolean' => filter_var($raw, FILTER_VALIDATE_BOOLEAN),
            default => $raw,
        };
    }
}
