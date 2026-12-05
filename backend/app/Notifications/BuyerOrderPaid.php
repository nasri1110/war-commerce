<?php

namespace App\Notifications;

use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Notifications\Notification;

/**
 * Pembayaran pesanan diterima (order menjadi paid). In-app saja.
 */
class BuyerOrderPaid extends Notification
{
    use OrderNotificationPayload;

    public function __construct(public readonly Order $order) {}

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
        $total = number_format((int) $this->order->total_amount, 0, ',', '.');

        return $this->orderPayload(
            $this->order,
            'order_paid',
            'Pembayaran diterima',
            "Pembayaran pesanan {$this->order->order_number} sebesar Rp{$total} sudah kami terima. Pesanan akan segera diproses.",
            $this->buyerOrderUrl($this->order),
            [
                'total_amount' => (int) $this->order->total_amount,
            ],
        );
    }
}
