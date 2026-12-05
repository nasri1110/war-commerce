<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Exceptions\ApiException;
use App\Models\Order;

/**
 * Menyusun data label kirim / invoice ringkas siap cetak untuk admin.
 *
 * Label hanya boleh dicetak untuk pesanan yang sudah pasti dikirim:
 * lunas (paid), sedang diproses (processing — termasuk COD yang memang
 * langsung masuk processing), sudah dikirim (shipped), atau selesai
 * (completed). Pesanan yang belum lunas / belum disetujui / batal /
 * kedaluwarsa / ditolak ditolak dengan kode LABEL_NOT_AVAILABLE agar
 * label tidak terbit untuk paket yang tidak akan pernah dikirim.
 * Order hasil refund berakhir cancelled (RefundService), jadi aturan
 * status ini sekaligus menutup label untuk pesanan yang sudah di-refund.
 */
class ShippingLabelService
{
    /** @var list<OrderStatus> */
    public const ELIGIBLE_STATUSES = [
        OrderStatus::Paid,
        OrderStatus::Processing,
        OrderStatus::Shipped,
        OrderStatus::Completed,
    ];

    private const COURIER_NAMES = [
        'jne' => 'JNE',
        'jnt' => 'J&T Express',
        'sicepat' => 'SiCepat',
    ];

    private const PAYMENT_METHOD_LABELS = [
        'qris' => 'QRIS',
        'va' => 'Virtual Account',
        'cod' => 'COD (Bayar di Tempat)',
        'store_credit' => 'Saldo Toko',
    ];

    public function __construct(private readonly StoreSettingService $settings) {}

    public function isEligible(Order $order): bool
    {
        return in_array($order->status, self::ELIGIBLE_STATUSES, true);
    }

    /**
     * @throws ApiException 422 LABEL_NOT_AVAILABLE bila status tidak memenuhi syarat.
     */
    public function buildLabel(Order $order): array
    {
        if (! $this->isEligible($order)) {
            throw new ApiException(
                "Label kirim hanya dapat dicetak untuk pesanan berstatus paid, processing, shipped, atau completed (status saat ini: {$order->status->value}).",
                'LABEL_NOT_AVAILABLE',
                422,
            );
        }

        $order->loadMissing(['items.productVariant', 'user:id,name,email,phone', 'payment']);

        $snapshot = is_array($order->shipping_address_snapshot) ? $order->shipping_address_snapshot : [];

        $items = [];
        $totalWeightGram = 0;
        $totalQty = 0;

        foreach ($order->items as $item) {
            $unitWeight = (int) ($item->productVariant?->weight_gram ?? 0);
            $lineWeight = $unitWeight * (int) $item->qty;
            $totalWeightGram += $lineWeight;
            $totalQty += (int) $item->qty;

            $items[] = [
                'product_name' => $item->product_name_snapshot,
                'variant_name' => $item->variant_name_snapshot,
                'sku' => $item->productVariant?->sku,
                'qty' => (int) $item->qty,
                'unit_price' => (int) $item->unit_price,
                'line_total' => (int) $item->line_total,
                'weight_gram' => $unitWeight,
                'total_weight_gram' => $lineWeight,
            ];
        }

        $isCod = $order->payment_method === PaymentMethod::Cod;
        $courierCode = strtolower((string) $order->courier_code);
        $courierService = strtoupper((string) $order->courier_service);
        $courierName = self::COURIER_NAMES[$courierCode] ?? strtoupper($courierCode);

        $recipientName = trim((string) ($snapshot['recipient_name'] ?? '')) ?: ($order->user?->name ?? '');
        $recipientPhone = trim((string) ($snapshot['phone'] ?? '')) ?: ($order->user?->phone ?? '');

        return [
            'order_id' => $order->id,
            'order_number' => $order->order_number,
            'order_date' => $order->created_at?->toISOString(),
            'status' => $order->status->value,
            'sender' => [
                'name' => (string) $this->settings->get('store_name', 'WarDrop'),
                'address' => (string) $this->settings->get('store_address', ''),
            ],
            'recipient' => [
                'name' => $recipientName,
                'phone' => $recipientPhone,
                'full_address' => (string) ($snapshot['full_address'] ?? ''),
                'district' => (string) ($snapshot['district'] ?? ''),
                'city' => (string) ($snapshot['city'] ?? ''),
                'province' => (string) ($snapshot['province'] ?? ''),
                'postal_code' => (string) ($snapshot['postal_code'] ?? ''),
                'address_line' => $this->composeAddressLine($snapshot),
            ],
            'courier' => [
                'code' => $courierCode,
                'service' => $courierService,
                'label' => trim("{$courierName} {$courierService}"),
            ],
            'tracking_number' => $order->tracking_number,
            'total_weight_gram' => $totalWeightGram,
            // Berat tertagih kurir: pembulatan kg ke atas, minimal 1 kg
            // (sama dengan perhitungan ShippingService::calculateRates).
            'billable_weight_kg' => max(1, (int) ceil(max(1, $totalWeightGram) / 1000)),
            'item_count' => $totalQty,
            'items' => $items,
            'payment' => [
                'method' => $order->payment_method->value,
                'method_label' => self::PAYMENT_METHOD_LABELS[$order->payment_method->value]
                    ?? strtoupper($order->payment_method->value),
                'is_cod' => $isCod,
                // Nominal yang ditagih kurir saat COD: sisa tagihan setelah
                // saldo toko (amountDue). Tanpa saldo toko nilainya sama
                // dengan total_amount pesanan.
                'cod_amount_due' => $isCod ? $order->amountDue() : null,
            ],
            'totals' => [
                'subtotal' => (int) $order->subtotal,
                'discount_amount' => (int) $order->discount_amount,
                'coupon_code' => $order->coupon_code,
                'shipping_cost' => (int) $order->shipping_cost,
                'service_fee' => (int) $order->service_fee,
                'store_credit_used' => (int) $order->store_credit_used,
                'total_amount' => (int) $order->total_amount,
            ],
            'notes' => $order->notes,
        ];
    }

    /**
     * Batch label: pesanan yang memenuhi syarat dikembalikan sebagai
     * label, sisanya dilaporkan di `rejected` (termasuk id yang tidak
     * ditemukan) agar admin tahu persis mana yang tidak tercetak.
     *
     * @param  list<int>  $orderIds
     * @return array{labels: list<array>, rejected: list<array{order_id: int, error_code: string, message: string}>}
     */
    public function buildLabels(array $orderIds): array
    {
        $orders = Order::query()
            ->with(['items.productVariant', 'user:id,name,email,phone', 'payment'])
            ->whereIn('id', $orderIds)
            ->get()
            ->keyBy('id');

        $labels = [];
        $rejected = [];

        foreach ($orderIds as $orderId) {
            $order = $orders->get($orderId);
            if (! $order) {
                $rejected[] = [
                    'order_id' => $orderId,
                    'error_code' => 'ORDER_NOT_FOUND',
                    'message' => "Pesanan #{$orderId} tidak ditemukan.",
                ];
                continue;
            }

            try {
                $labels[] = $this->buildLabel($order);
            } catch (ApiException $e) {
                $rejected[] = [
                    'order_id' => $orderId,
                    'error_code' => $e->errorCode,
                    'message' => $e->getMessage(),
                ];
            }
        }

        return ['labels' => $labels, 'rejected' => $rejected];
    }

    private function composeAddressLine(array $snapshot): string
    {
        $parts = array_filter([
            trim((string) ($snapshot['full_address'] ?? '')),
            trim((string) ($snapshot['district'] ?? '')),
            trim((string) ($snapshot['city'] ?? '')),
            trim((string) ($snapshot['province'] ?? '')),
            trim((string) ($snapshot['postal_code'] ?? '')),
        ], fn (string $part): bool => $part !== '');

        return implode(', ', $parts);
    }
}
