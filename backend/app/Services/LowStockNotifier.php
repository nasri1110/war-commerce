<?php

namespace App\Services;

use App\Enums\UserRole;
use App\Models\ProductVariant;
use App\Models\User;
use App\Notifications\AdminLowStock;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification as NotificationFacade;
use Throwable;

/**
 * Peringatan stok menipis untuk stok reguler varian produk.
 *
 * Cara kerja (satu pintu, dipanggil SETELAH transaksi stok commit):
 * - Stok <= ambang `low_stock_threshold` dan `low_stock_notified_at`
 *   masih null -> klaim atomik (UPDATE ... WHERE low_stock_notified_at
 *   IS NULL) lalu kirim notifikasi in-app ke semua admin + owner.
 *   Klaim atomik memastikan dua checkout bersamaan pada varian yang
 *   sama tidak menghasilkan notifikasi ganda.
 * - Stok naik kembali di atas ambang (restock lewat edit produk, atau
 *   stok kembali dari order batal/kedaluwarsa/refund) -> penanda
 *   dikosongkan agar penurunan berikutnya memicu notifikasi baru.
 * - Ambang 0 berarti peringatan nonaktif: tidak ada notifikasi, dan
 *   penanda lama dibersihkan agar pengaktifan ulang ambang dapat
 *   memicu notifikasi pada penurunan berikutnya.
 *
 * Dipanggil dari titik-titik mutasi stok reguler:
 * CheckoutService (decrement saat checkout direct), OrderExpirationService
 * (increment saat order dilepas), dan ProductController admin (edit
 * stok manual). Stok item war (remaining_stock) sengaja tidak dicakup:
 * stok rilis memang dirancang habis saat war dan sudah terpantau lewat
 * panel rilis/analitik owner.
 *
 * Semua kegagalan ditelan + dicatat ke log (pola OrderNotificationService
 * dan ReviewService) agar transaksi utama tidak pernah gagal hanya
 * karena peringatan stok bermasalah. Bila pengiriman notifikasi gagal
 * setelah klaim, klaim dilepas lagi agar penurunan berikutnya dapat
 * mencoba mengirim ulang.
 */
class LowStockNotifier
{
    public function __construct(
        private readonly StoreSettingService $settings,
    ) {}

    /**
     * Periksa satu varian setelah stoknya berubah. Aman dipanggil
     * berulang: varian yang sudah ternotifikasi tidak dinotifikasi lagi
     * sampai stoknya naik di atas ambang terlebih dahulu.
     */
    public function checkVariant(int $variantId): void
    {
        try {
            $this->evaluate($variantId);
        } catch (Throwable $e) {
            Log::warning('Gagal mengevaluasi peringatan stok menipis.', [
                'variant_id' => $variantId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * @param  iterable<int>  $variantIds
     */
    public function checkVariants(iterable $variantIds): void
    {
        $unique = [];
        foreach ($variantIds as $variantId) {
            $unique[(int) $variantId] = true;
        }

        foreach (array_keys($unique) as $variantId) {
            $this->checkVariant($variantId);
        }
    }

    private function evaluate(int $variantId): void
    {
        $threshold = (int) $this->settings->get('low_stock_threshold', 5);

        /** @var ProductVariant|null $variant */
        $variant = ProductVariant::query()->with('product')->find($variantId);

        if ($variant === null || ! $variant->is_active || $variant->product === null || ! $variant->product->is_active) {
            return;
        }

        $stock = (int) $variant->stock_regular;

        // Ambang 0 = peringatan nonaktif. Penanda lama dibersihkan agar
        // saat ambang diaktifkan lagi, penurunan berikutnya menotifikasi.
        if ($threshold <= 0) {
            $this->clearFlag($variant);

            return;
        }

        // Stok aman lagi: kosongkan penanda agar penurunan berikutnya
        // memicu notifikasi baru.
        if ($stock > $threshold) {
            $this->clearFlag($variant);

            return;
        }

        if ($variant->low_stock_notified_at !== null) {
            return;
        }

        // Klaim atomik: hanya pemanggil yang berhasil mengubah null ->
        // timestamp yang boleh mengirim notifikasi.
        $claimed = ProductVariant::query()
            ->whereKey($variant->id)
            ->whereNull('low_stock_notified_at')
            ->update(['low_stock_notified_at' => now()]);

        if ($claimed !== 1) {
            return;
        }

        try {
            $staff = User::query()
                ->whereIn('role', [UserRole::Admin->value, UserRole::Owner->value])
                ->where('is_active', true)
                ->get();

            if ($staff->isNotEmpty()) {
                NotificationFacade::send($staff, new AdminLowStock(
                    productId: (int) $variant->product->id,
                    productName: (string) $variant->product->name,
                    variantId: (int) $variant->id,
                    variantName: (string) $variant->name,
                    sku: (string) $variant->sku,
                    stock: $stock,
                    threshold: $threshold,
                ));
            }
        } catch (Throwable $e) {
            // Pengiriman gagal: lepas klaim agar penurunan berikutnya
            // dapat mencoba lagi, lalu catat ke log.
            ProductVariant::query()
                ->whereKey($variant->id)
                ->update(['low_stock_notified_at' => null]);

            Log::warning('Gagal mengirim notifikasi stok menipis.', [
                'variant_id' => $variant->id,
                'stock' => $stock,
                'threshold' => $threshold,
                'error' => $e->getMessage(),
            ]);
        }
    }

    private function clearFlag(ProductVariant $variant): void
    {
        if ($variant->low_stock_notified_at === null) {
            return;
        }

        ProductVariant::query()
            ->whereKey($variant->id)
            ->whereNotNull('low_stock_notified_at')
            ->update(['low_stock_notified_at' => null]);
    }
}
