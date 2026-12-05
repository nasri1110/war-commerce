<?php

namespace App\Notifications;

use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Notifications\Notification;

/**
 * Pesanan dikirim admin (status shipped) dengan nomor resi. In-app saja.
 */
class BuyerOrderShipped extends Notification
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
        $courier = strtoupper((string) $this->order->courier_code);
        $message = "Pesanan {$this->order->order_number} sudah dikirim";
        $message .= $courier !== '' ? " via {$courier}" : '';
        $message .= $this->order->tracking_number ? " dengan nomor resi {$this->order->tracking_number}." : '.';

        return $this->orderPayload(
            $this->order,
            'order_shipped',
            'Pesanan dikirim',
            $message,
            $this->buyerOrderUrl($this->order),
            [
                'tracking_number' => $this->order->tracking_number,
                'courier_code' => $this->order->courier_code,
            ],
        );
    }
}
