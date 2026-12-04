<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\UserAddress;

class ShippingService
{
    private const COURIERS = [
        [
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'label' => 'JNE Reguler (2-3 hari)',
            'multiplier' => 1.0,
            'supports_cod' => true,
        ],
        [
            'courier_code' => 'jne',
            'courier_service' => 'YES',
            'label' => 'JNE Yakin Esok Sampai (1 hari)',
            'multiplier' => 1.8,
            'supports_cod' => false,
        ],
        [
            'courier_code' => 'jnt',
            'courier_service' => 'EZ',
            'label' => 'J&T Express EZ (2-3 hari)',
            'multiplier' => 1.05,
            'supports_cod' => true,
        ],
        [
            'courier_code' => 'sicepat',
            'courier_service' => 'BEST',
            'label' => 'SiCepat BEST (1-2 hari)',
            'multiplier' => 1.35,
            'supports_cod' => true,
        ],
    ];

    public function __construct(private readonly StoreSettingService $settings) {}

    public function calculateRates(UserAddress $address, int $totalWeightGram): array
    {
        $baseRatePerKg = max(5000, (int) $this->settings->get('default_shipping_flat_rate', 18000));
        $billableKg = max(1, (int) ceil(max(1, $totalWeightGram) / 1000));

        // Zone modifier based on province name for realistic domestic estimates
        $province = strtolower($address->province);
        $zoneFactor = match (true) {
            str_contains($province, 'jakarta') || str_contains($province, 'banten') || str_contains($province, 'jawa barat') => 1.0,
            str_contains($province, 'jawa') || str_contains($province, 'yogyakarta') || str_contains($province, 'bali') => 1.25,
            str_contains($province, 'sumatera') || str_contains($province, 'kalimantan') => 1.6,
            default => 2.1,
        };

        return array_map(function (array $courier) use ($baseRatePerKg, $billableKg, $zoneFactor): array {
            $rawCost = $baseRatePerKg * $billableKg * $zoneFactor * $courier['multiplier'];
            $cost = (int) (ceil($rawCost / 1000) * 1000);

            return [
                'courier_code' => $courier['courier_code'],
                'courier_service' => $courier['courier_service'],
                'label' => $courier['label'],
                'cost' => $cost,
                'supports_cod' => $courier['supports_cod'],
                'billable_kg' => $billableKg,
            ];
        }, self::COURIERS);
    }

    public function resolveRate(UserAddress $address, int $totalWeightGram, string $courierCode, string $courierService, bool $isCod): int
    {
        $rates = $this->calculateRates($address, $totalWeightGram);

        foreach ($rates as $rate) {
            if ($rate['courier_code'] === strtolower($courierCode) && strtoupper($rate['courier_service']) === strtoupper($courierService)) {
                if ($isCod && ! $rate['supports_cod']) {
                    throw new ApiException('Layanan kurir yang dipilih tidak mendukung metode COD.', 'COURIER_COD_UNSUPPORTED', 422);
                }

                return $rate['cost'];
            }
        }

        throw new ApiException('Pilihan kurir dan layanan pengiriman tidak valid.', 'INVALID_COURIER', 422);
    }
}
