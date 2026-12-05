<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Coupon;
use App\Models\CouponUsage;
use App\Models\Order;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

/**
 * Logika kupon/voucher WarDrop.
 *
 * Basis perhitungan diskon adalah subtotal produk saja (tanpa ongkir):
 * - percent: floor(subtotal * value / 100), dibatasi max_discount bila diisi.
 * - fixed:   min(value, subtotal).
 * Diskon tidak pernah melebihi subtotal sehingga total tidak bisa negatif.
 *
 * Service fee checkout dihitung dari (subtotal - diskon + ongkir) — lihat
 * CheckoutService. Total akhir: subtotal - diskon + ongkir + service_fee.
 *
 * Kuota dikonsumsi saat order dibuat (di dalam transaksi checkout yang
 * sama, termasuk mode persetujuan admin saat order masih pending_approval)
 * dan dikembalikan saat order dibatalkan/kedaluwarsa/ditolak lewat
 * releaseForOrder() yang idempoten.
 */
class CouponService
{
    public function __construct(
        private readonly CartService $cartService,
    ) {}

    /**
     * Normalisasi kode kupon: trim + UPPERCASE. String kosong menjadi null
     * agar "tidak pakai kupon" dan "kode kosong" berperilaku sama.
     */
    public function normalizeCode(?string $code): ?string
    {
        if ($code === null) {
            return null;
        }

        $normalized = strtoupper(trim($code));

        return $normalized === '' ? null : $normalized;
    }

    /**
     * Hitung nominal diskon murni (tanpa validasi kelayakan).
     */
    public function calculateDiscount(Coupon $coupon, int $subtotal): int
    {
        if ($subtotal <= 0) {
            return 0;
        }

        if ($coupon->type === Coupon::TYPE_PERCENT) {
            $discount = intdiv($subtotal * (int) $coupon->value, 100);

            if ($coupon->max_discount !== null) {
                $discount = min($discount, (int) $coupon->max_discount);
            }

            return min($discount, $subtotal);
        }

        return min((int) $coupon->value, $subtotal);
    }

    /**
     * Validasi penuh kelayakan kupon lalu kembalikan nominal diskon.
     *
     * Periode berlaku inklusif: kupon valid bila starts_at <= now <= expires_at
     * (batas yang null berarti tanpa batas di sisi itu).
     *
     * @throws ApiException dengan error_code berkode untuk setiap alasan tolak.
     */
    public function validateAndCalculate(
        Coupon $coupon,
        User $user,
        int $subtotal,
        bool $hasWarItems,
        ?CarbonInterface $now = null,
    ): int {
        $now ??= now();

        if (! $coupon->is_active) {
            throw new ApiException('Kode kupon tidak aktif.', 'COUPON_INACTIVE', 422);
        }

        if ($coupon->starts_at !== null && $now->lt($coupon->starts_at)) {
            throw new ApiException('Kode kupon belum berlaku.', 'COUPON_NOT_STARTED', 422);
        }

        if ($coupon->expires_at !== null && $now->gt($coupon->expires_at)) {
            throw new ApiException('Kode kupon sudah kedaluwarsa.', 'COUPON_EXPIRED', 422);
        }

        if ($coupon->applies_to === Coupon::APPLIES_REGULAR_ONLY && $hasWarItems) {
            throw new ApiException(
                'Kode kupon ini hanya berlaku untuk produk reguler dan tidak dapat dipakai pada keranjang berisi item rilis.',
                'COUPON_NOT_APPLICABLE',
                422,
            );
        }

        if ($subtotal < (int) $coupon->min_purchase) {
            throw new ApiException(
                'Belanja minimum untuk kupon ini belum tercapai (minimum Rp '.number_format((int) $coupon->min_purchase, 0, ',', '.').').',
                'COUPON_MIN_PURCHASE_NOT_MET',
                422,
            );
        }

        if ($coupon->quota !== null && (int) $coupon->used_count >= (int) $coupon->quota) {
            throw new ApiException('Kuota kupon sudah habis.', 'COUPON_QUOTA_EXHAUSTED', 422);
        }

        if ($coupon->per_user_limit !== null) {
            $usedByUser = CouponUsage::query()
                ->where('coupon_id', $coupon->id)
                ->where('user_id', $user->id)
                ->count();

            if ($usedByUser >= (int) $coupon->per_user_limit) {
                throw new ApiException(
                    'Anda sudah mencapai batas pemakaian kupon ini.',
                    'COUPON_USER_LIMIT_REACHED',
                    422,
                );
            }
        }

        return $this->calculateDiscount($coupon, $subtotal);
    }

    /**
     * Preview kupon terhadap keranjang user saat ini (server-side, tanpa
     * mengonsumsi kuota). Checkout tetap memvalidasi ulang di dalam
     * transaksi dengan lockForUpdate.
     *
     * @return array{valid: bool, code: string, discount_amount: int, subtotal: int, new_subtotal: int, message: string}
     */
    public function preview(User $user, string $code): array
    {
        $normalized = $this->normalizeCode($code);
        if ($normalized === null) {
            throw new ApiException('Kode kupon wajib diisi.', 'COUPON_NOT_FOUND', 422);
        }

        $coupon = Coupon::query()->where('code', $normalized)->first();
        if (! $coupon) {
            throw new ApiException('Kode kupon tidak ditemukan.', 'COUPON_NOT_FOUND', 422);
        }

        $summary = $this->cartService->summary($user);
        $subtotal = (int) $summary['subtotal'];
        if ($subtotal <= 0 || (int) $summary['item_count'] === 0) {
            throw new ApiException('Keranjang belanja Anda kosong.', 'EMPTY_CART', 422);
        }

        $discount = $this->validateAndCalculate(
            $coupon,
            $user,
            $subtotal,
            (bool) $summary['has_war_items'],
        );

        return [
            'valid' => true,
            'code' => $coupon->code,
            'discount_amount' => $discount,
            'subtotal' => $subtotal,
            'new_subtotal' => $subtotal - $discount,
            'message' => 'Kupon berhasil diterapkan.',
        ];
    }

    /**
     * Kembalikan kuota kupon untuk sebuah order: hapus coupon_usages order
     * itu dan kurangi used_count secara atomik (tidak pernah negatif).
     *
     * WAJIB dipanggil di dalam transaksi DB yang sama dengan release stok,
     * dengan baris order sudah terkunci (lockForUpdate) oleh pemanggil.
     * Idempoten: panggilan kedua tidak menemukan usage lagi sehingga
     * used_count tidak dikurangi dua kali. Snapshot coupon_code dan
     * discount_amount pada order sengaja dipertahankan sebagai riwayat.
     */
    public function releaseForOrder(Order $order): void
    {
        $usages = CouponUsage::query()
            ->where('order_id', $order->id)
            ->lockForUpdate()
            ->get();

        if ($usages->isEmpty()) {
            return;
        }

        // Kelompokkan per kupon (secara desain satu usage per order, tetapi
        // tetap benar bila suatu saat ada lebih dari satu).
        $countsByCoupon = $usages->groupBy('coupon_id')->map->count();

        CouponUsage::query()->where('order_id', $order->id)->delete();

        foreach ($countsByCoupon as $couponId => $count) {
            // Decrement atomik dengan lantai 0 agar used_count tidak negatif
            // walau data pernah tidak konsisten.
            DB::table('coupons')
                ->where('id', $couponId)
                ->update([
                    'used_count' => DB::raw('CASE WHEN used_count >= '.(int) $count.' THEN used_count - '.(int) $count.' ELSE 0 END'),
                    'updated_at' => now(),
                ]);
        }
    }
}
