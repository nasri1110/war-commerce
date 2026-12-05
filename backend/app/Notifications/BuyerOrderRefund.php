<?php

namespace App\Notifications;

use App\Enums\RefundMethod;
use App\Enums\RefundStatus;
use App\Models\Order;
use App\Notifications\Concerns\OrderNotificationPayload;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Queue\SerializesModels;

/**
 * Perubahan status refund pesanan. In-app di setiap perubahan
 * (processing/completed/failed); email hanya saat completed.
 * Di-queue mengikuti pola BuyerOrderApproved.
 */
class BuyerOrderRefund extends Notification implements ShouldQueue
{
    use OrderNotificationPayload, Queueable, SerializesModels;

    public function __construct(public readonly Order $order) {}

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return $this->order->refund_status === RefundStatus::Completed
            ? ['database', 'mail']
            : ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toDatabase(object $notifiable): array
    {
        return $this->orderPayload(
            $this->order,
            'order_refund_'.$this->order->refund_status->value,
            $this->title(),
            $this->message(),
            $this->buyerOrderUrl($this->order),
            [
                'refund_status' => $this->order->refund_status->value,
                'refund_amount' => $this->order->refund_amount !== null ? (int) $this->order->refund_amount : null,
                'refund_method' => $this->order->refund_method?->value,
                'refund_reference' => $this->order->refund_reference,
            ],
        );
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject($this->title().' — WarDrop')
            ->greeting('Halo, '.$notifiable->name)
            ->line($this->message())
            ->action('Lihat Pesanan', $this->frontendUrl($this->buyerOrderUrl($this->order)))
            ->line('Terima kasih sudah belanja di WarDrop.');
    }

    private function title(): string
    {
        return match ($this->order->refund_status) {
            RefundStatus::Completed => 'Refund selesai',
            RefundStatus::Failed => 'Refund gagal diproses',
            default => 'Refund sedang diproses',
        };
    }

    private function message(): string
    {
        $amount = number_format((int) $this->order->refund_amount, 0, ',', '.');
        $number = $this->order->order_number;

        return match ($this->order->refund_status) {
            RefundStatus::Completed => "Refund pesanan {$number} sebesar Rp{$amount} sudah selesai".$this->destinationText().'.',
            RefundStatus::Failed => "Refund pesanan {$number} sebesar Rp{$amount} gagal diproses. Tim kami akan mencoba lagi; pantau status pesanan Anda.",
            default => "Refund pesanan {$number} sebesar Rp{$amount} sedang kami proses".$this->destinationText().'.',
        };
    }

    private function destinationText(): string
    {
        return match ($this->order->refund_method) {
            RefundMethod::StoreCredit => ' dan dikreditkan ke saldo toko Anda',
            RefundMethod::ManualTransfer => ' ke rekening Anda',
            RefundMethod::Gateway => ' ke sumber pembayaran asal',
            default => '',
        };
    }
}
