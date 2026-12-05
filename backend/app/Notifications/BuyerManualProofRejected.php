<?php

namespace App\Notifications;

use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Notifications\Notification;

/**
 * Bukti transfer manual pembeli ditolak admin; pembeli diminta
 * mengunggah ulang bukti yang benar. In-app saja.
 */
class BuyerManualProofRejected extends Notification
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
        $reason = trim((string) $this->order->manual_proof_rejection_reason);
        $message = "Bukti transfer pesanan {$this->order->order_number} belum dapat kami terima."
            .($reason !== '' ? " Alasan: {$reason}." : '')
            .' Silakan unggah ulang bukti transfer yang benar.';

        return $this->orderPayload(
            $this->order,
            'manual_proof_rejected',
            'Bukti transfer ditolak',
            $message,
            $this->buyerOrderUrl($this->order),
            [
                'manual_proof_rejection_reason' => $this->order->manual_proof_rejection_reason,
            ],
        );
    }
}
