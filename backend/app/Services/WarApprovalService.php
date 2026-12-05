<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Exceptions\ApiException;
use App\Jobs\ExpireUnpaidOrderJob;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\User;
use App\Models\WarEventItem;
use App\Services\Payment\PaymentService;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Persetujuan admin untuk rilis war mode "approval".
 *
 * Checkout mode approval hanya membuat order pending_approval (antrean FIFO)
 * tanpa me-reserve stok dan tanpa charge. Service ini yang menjalankan
 * approve (reserve stok atomik + charge + timer bayar dimulai) dan reject
 * (tanpa efek stok), dengan pola yang sama seperti CheckoutService mode
 * direct: Redis gate lebih dulu, transaksi DB dengan row lock, charge
 * gateway setelah commit.
 */
class WarApprovalService
{
    public function __construct(
        private readonly WarStockService $warStock,
        private readonly PaymentService $paymentService,
        private readonly OrderExpirationService $expirationService,
        private readonly AuditLogService $audit,
        private readonly OrderNotificationService $notifications,
        private readonly CouponService $couponService,
        private readonly WalletService $wallet,
    ) {}

    /**
     * Setujui satu order antrean: reserve stok war, buat charge pembayaran,
     * dan mulai timer batas bayar. Untuk COD langsung ke Processing.
     */
    public function approve(Order $order, User $admin): Order
    {
        $reservedRedisItems = [];

        try {
            $order->loadMissing('items');

            // Layer 1: gerbang Redis atomik yang sama dengan checkout direct.
            // Bila stok sudah dipegang pemenang lain, approve ditolak di sini.
            foreach ($order->items as $item) {
                if ($item->war_event_item_id !== null) {
                    $ok = $this->warStock->reserve($item->war_event_item_id, $item->qty);
                    if (! $ok) {
                        throw new ApiException(
                            'Stok war sudah habis atau sedang dipegang pembeli lain yang lebih dulu disetujui.',
                            'OUT_OF_STOCK',
                            422,
                        );
                    }
                    $reservedRedisItems[] = [
                        'id' => $item->war_event_item_id,
                        'qty' => $item->qty,
                    ];
                }
            }

            // Layer 2: transaksi DB dengan row lock pada order + item war.
            // Cek status di dalam lock mencegah approve ganda (double-click /
            // dua admin bersamaan) me-reserve atau men-charge dua kali.
            $approved = DB::transaction(function () use ($order): Order {
                /** @var Order $locked */
                $locked = Order::query()
                    ->with(['items', 'payment', 'warEvent'])
                    ->whereKey($order->id)
                    ->lockForUpdate()
                    ->firstOrFail();

                if ($locked->status !== OrderStatus::PendingApproval) {
                    throw new ApiException(
                        'Pesanan ini tidak lagi menunggu persetujuan.',
                        'ORDER_NOT_PENDING_APPROVAL',
                        422,
                    );
                }

                foreach ($locked->items as $item) {
                    if ($item->war_event_item_id === null) {
                        continue;
                    }

                    /** @var WarEventItem $lockedWarItem */
                    $lockedWarItem = WarEventItem::query()
                        ->whereKey($item->war_event_item_id)
                        ->lockForUpdate()
                        ->firstOrFail();

                    if ($lockedWarItem->remaining_stock < $item->qty) {
                        throw new ApiException(
                            'Stok war sudah habis atau sedang dipegang pembeli lain yang lebih dulu disetujui.',
                            'OUT_OF_STOCK',
                            422,
                        );
                    }

                    // Batas per akun dihitung ulang tanpa order antrean lain
                    // (order ini sendiri yang sedang di-approve).
                    $alreadyPurchased = (int) OrderItem::query()
                        ->where('war_event_item_id', $lockedWarItem->id)
                        ->where('order_id', '!=', $locked->id)
                        ->whereHas('order', function ($q) use ($locked): void {
                            $q->where('user_id', $locked->user_id)
                                ->whereNotIn('status', [
                                    OrderStatus::Cancelled->value,
                                    OrderStatus::Expired->value,
                                    OrderStatus::Rejected->value,
                                    OrderStatus::PendingApproval->value,
                                ]);
                        })
                        ->sum('qty');

                    if (($alreadyPurchased + $item->qty) > $lockedWarItem->max_qty_per_user) {
                        throw new ApiException(
                            "Batas maksimal pembelian war ({$lockedWarItem->max_qty_per_user} pcs/akun) tercapai.",
                            'MAX_QTY_EXCEEDED',
                            422,
                        );
                    }

                    $lockedWarItem->decrement('remaining_stock', $item->qty);
                }

                $isCod = $locked->payment_method === PaymentMethod::Cod;
                // Lunas penuh dengan saldo toko: tidak ada sisa yang
                // ditagih, order langsung Paid tanpa charge/timer.
                $paidByStoreCredit = $locked->amountDue() === 0 && (int) $locked->store_credit_used > 0;
                $expiresAt = ($isCod || $paidByStoreCredit)
                    ? null
                    : now()->addMinutes($this->resolveTimeoutMinutes($locked));

                $locked->update([
                    'status' => $paidByStoreCredit
                        ? OrderStatus::Paid
                        : ($isCod ? OrderStatus::Processing : OrderStatus::PendingPayment),
                    'expires_at' => $expiresAt,
                    'paid_at' => $paidByStoreCredit ? now() : $locked->paid_at,
                ]);

                if ($locked->payment) {
                    $paymentUpdates = ['expires_at' => $expiresAt];
                    if ($paidByStoreCredit) {
                        $paymentUpdates['status'] = PaymentStatus::Paid;
                        $paymentUpdates['paid_at'] = now();
                    }
                    $locked->payment->update($paymentUpdates);
                }

                return $locked->fresh(['items', 'payment', 'warEvent']);
            });

            // Charge gateway setelah commit, pola yang sama dengan checkout
            // direct. Bila gagal, order dibatalkan dan stok dikembalikan
            // agar tidak ada reserve yang nyangkut setengah jalan.
            // Order lunas penuh dengan saldo toko tidak di-charge.
            // Transfer manual juga tidak di-charge: pembeli mentransfer
            // sendiri lalu mengunggah bukti untuk dikonfirmasi admin.
            // Metode yang dimatikan owner di tengah jalan TIDAK memblokir
            // approve order antrean yang sudah ada (tidak ada cek
            // payment_*_enabled di sini).
            if ($approved->payment_method !== PaymentMethod::Cod && $approved->payment_method !== PaymentMethod::ManualTransfer && $approved->amountDue() > 0) {
                try {
                    $bankCode = $approved->payment?->bank_code;
                    $this->paymentService->chargePendingPayment($approved, $approved->payment_method, $bankCode);
                    $approved->load('payment');
                } catch (Throwable $e) {
                    $this->expirationService->releaseOrder($approved->id, OrderStatus::Cancelled);
                    $reservedRedisItems = [];

                    throw $e;
                }
            }

            if ($approved->expires_at !== null) {
                ExpireUnpaidOrderJob::dispatch($approved->id)->delay($approved->expires_at);
            }

            $this->audit->record(
                $admin,
                'order.approved',
                Order::class,
                $approved->id,
                ['status' => OrderStatus::PendingApproval->value],
                [
                    'status' => $approved->status->value,
                    'expires_at' => $approved->expires_at?->toISOString(),
                    'order_number' => $approved->order_number,
                ],
            );

            // Beri tahu pembeli bahwa ia terpilih dan timer bayar berjalan
            // (in-app + email ter-queue). Kegagalan notifikasi tidak
            // menggagalkan approve.
            $this->notifications->notifyBuyerApproved($approved);

            return $approved;
        } catch (Throwable $e) {
            foreach ($reservedRedisItems as $reserved) {
                $this->warStock->release($reserved['id'], $reserved['qty']);
            }

            throw $e;
        }
    }

    /**
     * Tolak satu order antrean. Tidak ada stok yang disentuh karena order
     * pending_approval belum memegang stok apa pun.
     */
    public function reject(Order $order, User $admin, ?string $reason = null): Order
    {
        $rejected = DB::transaction(function () use ($order, $reason): Order {
            /** @var Order $locked */
            $locked = Order::query()
                ->with('payment')
                ->whereKey($order->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($locked->status !== OrderStatus::PendingApproval) {
                throw new ApiException(
                    'Pesanan ini tidak lagi menunggu persetujuan.',
                    'ORDER_NOT_PENDING_APPROVAL',
                    422,
                );
            }

            $locked->update([
                'status' => OrderStatus::Rejected,
                'rejection_reason' => $reason,
            ]);

            if ($locked->payment) {
                $locked->payment->update(['status' => PaymentStatus::Cancelled]);
            }

            // Saldo toko yang dipakai checkout antrean dikembalikan
            // dengan pola idempoten yang sama seperti kuota kupon.
            $this->wallet->releaseForOrder($locked);

            // Kuota kupon dikonsumsi saat order antrean dibuat; penolakan
            // mengembalikannya di transaksi yang sama (idempoten).
            $this->couponService->releaseForOrder($locked);

            return $locked->fresh(['items', 'payment']);
        });

        $this->audit->record(
            $admin,
            'order.rejected',
            Order::class,
            $rejected->id,
            ['status' => OrderStatus::PendingApproval->value],
            [
                'status' => OrderStatus::Rejected->value,
                'rejection_reason' => $reason,
                'order_number' => $rejected->order_number,
            ],
        );

        // Beri tahu pembeli bahwa ordernya belum terpilih (beserta alasan
        // bila ada). Kegagalan notifikasi tidak menggagalkan reject.
        $this->notifications->notifyBuyerRejected($rejected);

        return $rejected;
    }

    /**
     * Batas bayar setelah approve. payment_timeout_minutes event dipakai
     * bila admin mengaturnya secara khusus; nilai 15 adalah default schema
     * sehingga dianggap "tidak diatur" dan jatuh ke default dinamis per
     * metode (QRIS 10 menit, VA 15 menit — lihat config/wardrop.php).
     */
    private function resolveTimeoutMinutes(Order $order): int
    {
        $eventTimeout = $order->warEvent?->payment_timeout_minutes;

        if ($eventTimeout !== null && $eventTimeout !== 15) {
            return $eventTimeout;
        }

        return match ($order->payment_method) {
            PaymentMethod::Qris => (int) config('wardrop.approval_payment_timeout_minutes.qris', 10),
            PaymentMethod::Va => (int) config('wardrop.approval_payment_timeout_minutes.va', 15),
            PaymentMethod::ManualTransfer => (int) config('wardrop.approval_payment_timeout_minutes.manual_transfer', 120),
            PaymentMethod::Cod => 0,
            // Lunas penuh saldo toko tidak pernah sampai sini (timer
            // null); case ini hanya menjaga match tetap exhaustif.
            PaymentMethod::StoreCredit => 0,
        };
    }
}
