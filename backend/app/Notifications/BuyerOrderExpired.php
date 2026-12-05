<?php

namespace App\Notifications;

use App\Enums\OrderStatus;
use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Notifications\Notification;

/**
 * Pesanan kedaluwarsa (tidak dibayar sampai batas waktu) atau dibatalkan
 * (gagal bayar / dibatalkan sistem atau admin). In-app saja. Status akhir
 * diteruskan eksplisit agar pesan tidak bergantung pada state model yang
 * mungkin sudah berubah saat notifikasi dibangun.
 */
class BuyerOrderExpired extends Notification
{
    use OrderNotificationPayload;

    public function __construct(
        public readonly Order $order,
        public readonly OrderStatus $finalStatus,
    ) {}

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
        $isExpired = $this->finalStatus === OrderStatus::Expired;

        return $this->orderPayload(
            $this->order,
            $isExpired ? 'order_expired' : 'order_cancelled',
            $isExpired ? 'Pesanan kedaluwarsa' : 'Pesanan dibatalkan',
            $isExpired
                ? "Pesanan {$this->order->order_number} kedaluwarsa karena pembayaran tidak diterima sampai batas waktu. Stok telah dilepas kembali."
                : "Pesanan {$this->order->order_number} dibatalkan. Stok telah dilepas kembali.",
            $this->buyerOrderUrl($this->order),
            [
                'status' => $this->finalStatus->value,
            ],
        );
    }
}
