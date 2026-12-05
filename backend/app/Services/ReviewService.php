<?php

namespace App\Services;

use App\Enums\ReviewStatus;
use App\Enums\UserRole;
use App\Models\Review;
use App\Models\User;
use App\Notifications\AdminNewReview;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification as NotificationFacade;
use Throwable;

/**
 * Logika bersama fitur ulasan: ringkasan rating produk (dipakai
 * CatalogController dan daftar ulasan publik) dan notifikasi ulasan
 * baru ke admin + owner. Kegagalan notifikasi ditelan + dicatat ke
 * log agar pembuatan ulasan tidak pernah gagal karenanya, mengikuti
 * pola OrderNotificationService.
 */
class ReviewService
{
    /**
     * Ringkasan rating dari ulasan visible saja.
     *
     * @return array{average: float|null, count: int, distribution: array<int, int>}
     */
    public function summaryForProduct(int $productId): array
    {
        $rows = Review::query()
            ->visible()
            ->where('product_id', $productId)
            ->selectRaw('rating, COUNT(*) as total')
            ->groupBy('rating')
            ->pluck('total', 'rating');

        $distribution = [];
        $count = 0;
        $weightedSum = 0;
        foreach (range(1, 5) as $star) {
            $total = (int) ($rows[$star] ?? 0);
            $distribution[$star] = $total;
            $count += $total;
            $weightedSum += $star * $total;
        }

        return [
            'average' => $count > 0 ? round($weightedSum / $count, 2) : null,
            'count' => $count,
            'distribution' => $distribution,
        ];
    }

    public function notifyStaffNewReview(Review $review): void
    {
        try {
            $staff = User::query()
                ->whereIn('role', [UserRole::Admin->value, UserRole::Owner->value])
                ->where('is_active', true)
                ->get();

            if ($staff->isNotEmpty()) {
                NotificationFacade::send($staff, new AdminNewReview($review));
            }
        } catch (Throwable $e) {
            Log::warning('Gagal mengirim notifikasi ulasan baru.', [
                'review_id' => $review->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Sanitasi teks ulasan: buang semua tag HTML lalu trim. Teks
     * kosong setelah sanitasi disimpan sebagai null. Frontend tetap
     * merender sebagai teks (React escape), ini lapisan kedua.
     */
    public function sanitizeBody(?string $body): ?string
    {
        if ($body === null) {
            return null;
        }

        $clean = trim(strip_tags($body));

        return $clean === '' ? null : $clean;
    }
}
