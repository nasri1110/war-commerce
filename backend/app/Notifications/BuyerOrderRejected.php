<?php

namespace App\Notifications;

use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Queue\SerializesModels;

/**
 * Order antrean persetujuan ditolak admin. In-app + email (di-queue),
 * menyertakan alasan penolakan bila admin mengisinya.
 */
class BuyerOrderRejected extends Notification implements ShouldQueue
{
    use OrderNotificationPayload, Queueable, SerializesModels;

    public function __construct(public readonly Order $order) {}

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return ['database', 'mail'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toDatabase(object $notifiable): array
    {
        return $this->orderPayload(
            $this->order,
            'order_rejected',
            'Pesanan belum terpilih',
            $this->message(),
            $this->buyerOrderUrl($this->order),
            [
                'rejection_reason' => $this->order->rejection_reason,
            ],
        );
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject('Pesanan belum terpilih — WarDrop')
            ->greeting('Halo, '.$notifiable->name)
            ->line($this->message())
            ->action('Lihat Pesanan', $this->frontendUrl($this->buyerOrderUrl($this->order)))
            ->line('Jangan khawatir, kamu masih bisa ikut rilis war berikutnya. Terima kasih sudah belanja di WarDrop.');
    }

    private function message(): string
    {
        $message = "Maaf, pesanan {$this->order->order_number} belum bisa disetujui admin pada rilis kali ini.";

        if (! empty($this->order->rejection_reason)) {
            $message .= " Alasan: {$this->order->rejection_reason}";
        }

        return $message;
    }
}
