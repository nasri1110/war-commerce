<?php

namespace App\Notifications;

use App\Models\Review;
use Illuminate\Notifications\Notification;

/**
 * Ulasan produk baru masuk. Dikirim ke semua user role admin + owner
 * agar bisa dimoderasi. In-app saja (channel database), mengikuti
 * pola payload notifikasi yang ada: event/title/message/url.
 */
class AdminNewReview extends Notification
{
    public function __construct(public readonly Review $review) {}

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toDatabase(object $notifiable): array
    {
        $buyerName = $this->review->user?->name ?? 'Pembeli';
        $productName = $this->review->product?->name ?? 'produk';

        return [
            'event' => 'admin_new_review',
            'title' => 'Ulasan produk baru',
            'message' => "{$buyerName} memberi rating {$this->review->rating}/5 untuk {$productName}.",
            'review_id' => $this->review->id,
            'product_id' => $this->review->product_id,
            'product_name' => $productName,
            'rating' => $this->review->rating,
            'url' => '/admin',
        ];
    }
}
