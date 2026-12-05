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
 * Pembeli terpilih: admin approve order antrean persetujuan.
 * In-app + email, dan di-queue agar proses approve tidak menunggu SMTP.
 */
class BuyerOrderApproved extends Notification implements ShouldQueue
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
            'order_approved',
            $this->title(),
            $this->message(),
            $this->buyerOrderUrl($this->order),
            [
                'expires_at' => $this->order->expires_at?->toISOString(),
                'payment_timeout_minutes' => $this->timeoutMinutes(),
            ],
        );
    }

    public function toMail(object $notifiable): MailMessage
    {
        $mail = (new MailMessage)
            ->subject($this->title().' — WarDrop')
            ->greeting('Halo, '.$notifiable->name)
            ->line($this->message())
            ->action(
                $this->order->expires_at !== null ? 'Bayar Sekarang' : 'Lihat Pesanan',
                $this->frontendUrl($this->buyerOrderUrl($this->order)),
            );

        if ($this->order->expires_at !== null) {
            $mail->line('Lewat dari batas waktu tersebut, pesanan otomatis kedaluwarsa dan stok dilepas ke antrean berikutnya.');
        }

        return $mail->line('Terima kasih sudah belanja di WarDrop.');
    }

    private function title(): string
    {
        return $this->order->expires_at !== null
            ? 'Kamu terpilih! Segera bayar'
            : 'Kamu terpilih! Pesanan disetujui';
    }

    private function message(): string
    {
        if ($this->order->expires_at === null) {
            // Lunas penuh dengan saldo toko: tidak ada yang perlu dibayar lagi.
            if ($this->order->payment_method === \App\Enums\PaymentMethod::StoreCredit) {
                return "Pesanan {$this->order->order_number} disetujui admin dan sudah lunas dengan saldo toko Anda.";
            }

            // COD: tidak ada timer bayar, pembayaran saat barang tiba.
            return "Pesanan {$this->order->order_number} disetujui admin. Siapkan pembayaran tunai (COD) saat barang tiba.";
        }

        $deadline = $this->order->expires_at->copy()->timezone('Asia/Jakarta')->format('d M Y, H:i');
        $minutes = $this->timeoutMinutes();

        return "Pesanan {$this->order->order_number} disetujui admin. Selesaikan pembayaran sebelum {$deadline} WIB (sekitar {$minutes} menit lagi) agar stok tidak hangus.";
    }

    private function timeoutMinutes(): ?int
    {
        if ($this->order->expires_at === null) {
            return null;
        }

        return max(0, (int) round(now()->diffInSeconds($this->order->expires_at, false) / 60));
    }
}
