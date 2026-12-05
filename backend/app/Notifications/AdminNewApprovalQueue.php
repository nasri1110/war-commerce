<?php

namespace App\Notifications;

use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Notification;
use Illuminate\Queue\SerializesModels;

/**
 * Order baru masuk antrean persetujuan admin (pending_approval).
 * Dikirim ke semua user role admin + owner. In-app saja.
 *
 * Di-queue (seperti notifikasi pembeli): checkout mode approval adalah
 * jalur panas saat war — query staff + insert notifikasi per staff tidak
 * boleh menambah latensi request checkout di tengah burst.
 */
class AdminNewApprovalQueue extends Notification implements ShouldQueue
{
    use OrderNotificationPayload, Queueable, SerializesModels;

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
        $buyerName = $this->order->user?->name ?? 'Pembeli';

        return $this->orderPayload(
            $this->order,
            'admin_new_approval_queue',
            'Antrean persetujuan baru',
            "Pesanan {$this->order->order_number} dari {$buyerName} menunggu persetujuan admin.",
            '/admin',
            [
                'buyer_name' => $buyerName,
                'war_event_id' => $this->order->war_event_id,
            ],
        );
    }
}
