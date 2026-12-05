<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentStatus;
use App\Models\Order;
use App\Models\ProductVariant;
use App\Models\WarEventItem;
use Illuminate\Support\Facades\DB;

class OrderExpirationService
{
    public function __construct(
        private readonly WarStockService $warStock,
        private readonly OrderNotificationService $notifications,
        private readonly CouponService $couponService,
        private readonly WalletService $wallet,
        private readonly LowStockNotifier $lowStock,
    ) {}

    /**
     * Transition an unpaid/cancellable order and atomically restore reserved stock.
     */
    public function releaseOrder(
        int $orderId,
        OrderStatus $targetStatus = OrderStatus::Expired,
        ?array $webhookPayload = null,
        bool $force = false,
    ): ?Order {
        $releasedWarItems = [];
        // Varian reguler yang stoknya dikembalikan di dalam transaksi;
        // penanda stok menipisnya dievaluasi ulang setelah commit agar
        // stok yang naik lagi di atas ambang mengosongkan penanda.
        $restoredVariantIds = [];
        // Diisi hanya bila status benar-benar berubah di dalam transaksi
        // ini, agar releaseOrder yang dipanggil ulang (job/webhook replay)
        // tidak mengirim notifikasi ganda ke pembeli.
        $transitionedTo = null;

        $order = DB::transaction(function () use ($orderId, $targetStatus, $webhookPayload, $force, &$releasedWarItems, &$restoredVariantIds, &$transitionedTo): ?Order {
            /** @var Order|null $lockedOrder */
            $lockedOrder = Order::query()
                ->with(['items', 'payment'])
                ->whereKey($orderId)
                ->lockForUpdate()
                ->first();

            if (! $lockedOrder) {
                return null;
            }

            // Order antrean persetujuan admin belum memegang stok apa pun:
            // tidak ada yang dilepas. Webhook gateway (force) tidak boleh
            // menyentuhnya sama sekali — belum ada charge untuk order ini.
            // Transisi manual admin ke Cancelled/Rejected hanya mengubah
            // status + record pembayaran.
            if ($lockedOrder->status === OrderStatus::PendingApproval) {
                if ($force || ! in_array($targetStatus, [OrderStatus::Cancelled, OrderStatus::Rejected], true)) {
                    return $lockedOrder;
                }

                $lockedOrder->update([
                    'status' => $targetStatus,
                    'cancelled_at' => $targetStatus === OrderStatus::Cancelled ? now() : $lockedOrder->cancelled_at,
                ]);

                if ($lockedOrder->payment) {
                    $lockedOrder->payment->update([
                        'status' => PaymentStatus::Cancelled,
                        'raw_webhook_payload' => $webhookPayload ?? $lockedOrder->payment->raw_webhook_payload,
                    ]);
                }

                // Kuota kupon sudah dikonsumsi saat order antrean dibuat,
                // jadi harus dikembalikan di transaksi yang sama (idempoten).
                $this->couponService->releaseForOrder($lockedOrder);

                // Saldo toko juga sudah terdebit saat order antrean
                // dibuat; kembalikan dengan pola idempoten yang sama.
                $this->wallet->releaseForOrder($lockedOrder);

                $transitionedTo = $targetStatus;

                return $lockedOrder->fresh(['items', 'payment']);
            }

            if (! $lockedOrder->status->occupiesStock()) {
                return $lockedOrder;
            }

            // A forced release comes from a gateway webhook (expire/cancel/
            // deny). It may only release orders still awaiting payment:
            // cancelling a paid order here would restore stock for an order
            // whose money was already received. Admin-initiated cancels do
            // not pass $force and keep their existing behaviour.
            if ($force && $lockedOrder->status !== OrderStatus::PendingPayment) {
                return $lockedOrder;
            }

            if ($targetStatus === OrderStatus::Expired) {
                if ($lockedOrder->status !== OrderStatus::PendingPayment) {
                    return $lockedOrder;
                }

                // Never expire an order before its payment deadline unless forced by an explicit gateway webhook.
                if (! $force && $lockedOrder->expires_at !== null && $lockedOrder->expires_at->isFuture()) {
                    return $lockedOrder;
                }
            }

            foreach ($lockedOrder->items as $item) {
                if ($item->war_event_item_id !== null) {
                    WarEventItem::query()
                        ->whereKey($item->war_event_item_id)
                        ->lockForUpdate()
                        ->increment('remaining_stock', $item->qty);

                    $releasedWarItems[] = [
                        'id' => $item->war_event_item_id,
                        'qty' => $item->qty,
                    ];
                } else {
                    ProductVariant::query()
                        ->whereKey($item->product_variant_id)
                        ->lockForUpdate()
                        ->increment('stock_regular', $item->qty);

                    $restoredVariantIds[] = (int) $item->product_variant_id;
                }
            }

            $lockedOrder->update([
                'status' => $targetStatus,
                'cancelled_at' => $targetStatus === OrderStatus::Cancelled ? now() : $lockedOrder->cancelled_at,
            ]);

            if ($lockedOrder->payment) {
                $paymentStatus = $targetStatus === OrderStatus::Expired
                    ? PaymentStatus::Expired
                    : PaymentStatus::Cancelled;

                $lockedOrder->payment->update([
                    'status' => $paymentStatus,
                    'raw_webhook_payload' => $webhookPayload ?? $lockedOrder->payment->raw_webhook_payload,
                ]);
            }

            // Kembalikan kuota kupon di transaksi yang sama dengan
            // release stok (idempoten: release ulang tidak mengembalikan
            // kuota dua kali karena usage sudah terhapus).
            $this->couponService->releaseForOrder($lockedOrder);

            // Kembalikan saldo toko yang dipakai checkout (idempoten:
            // hanya sisa debit bersih yang dikembalikan; refund yang
            // sudah completed sudah mengkreditkannya lebih dulu).
            $this->wallet->releaseForOrder($lockedOrder);

            $transitionedTo = $targetStatus;

            return $lockedOrder->fresh(['items', 'payment']);
        });

        // Release Redis counters only after DB transaction commits successfully
        foreach ($releasedWarItems as $released) {
            $this->warStock->release($released['id'], $released['qty']);
        }

        // Stok reguler yang kembali dapat menaikkan varian ke atas
        // ambang stok menipis: kosongkan penandanya agar penurunan
        // berikutnya memicu notifikasi baru. Kegagalan evaluasi
        // ditelan LowStockNotifier.
        if ($restoredVariantIds !== []) {
            $this->lowStock->checkVariants($restoredVariantIds);
        }

        // Beri tahu pembeli hanya bila transisi ke Expired/Cancelled
        // benar-benar terjadi pada panggilan ini. Transisi ke Rejected
        // tidak dinotifikasi di sini (itu ranah WarApprovalService).
        if ($order !== null && in_array($transitionedTo, [OrderStatus::Expired, OrderStatus::Cancelled], true)) {
            $this->notifications->notifyBuyerExpiredOrCancelled($order, $transitionedTo);
        }

        return $order;
    }

    public function expireOverdueOrders(): int
    {
        $overdueIds = Order::query()
            ->where('status', OrderStatus::PendingPayment->value)
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', now())
            ->pluck('id');

        $count = 0;
        foreach ($overdueIds as $orderId) {
            $released = $this->releaseOrder((int) $orderId, OrderStatus::Expired);
            if ($released && $released->status === OrderStatus::Expired) {
                $count++;
            }
        }

        return $count;
    }
}
