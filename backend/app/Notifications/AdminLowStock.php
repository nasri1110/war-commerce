<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Notification;
use Illuminate\Queue\SerializesModels;

/**
 * Stok reguler satu varian turun ke/di bawah ambang `low_stock_threshold`.
 * Dikirim ke semua user role admin + owner. In-app saja (channel database),
 * mengikuti pola payload notifikasi yang ada: event/title/message/url.
 *
 * Nilai produk/varian/stok diteruskan sebagai skalar (snapshot saat
 * pemicu terjadi), bukan model, agar isi notifikasi tidak berubah bila
 * stok bergerak lagi sebelum job queue dieksekusi. Di-queue mengikuti
 * pola AdminNewApprovalQueue: pemicu utamanya adalah checkout, jalur
 * panas saat burst, sehingga insert notifikasi per staff tidak boleh
 * menambah latensi request.
 */
class AdminLowStock extends Notification implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly int $productId,
        public readonly string $productName,
        public readonly int $variantId,
        public readonly string $variantName,
        public readonly string $sku,
        public readonly int $stock,
        public readonly int $threshold,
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
        return [
            'event' => 'admin_low_stock',
            'title' => 'Stok menipis',
            'message' => "Stok menipis: {$this->productName} — {$this->variantName} tersisa {$this->stock}.",
            'product_id' => $this->productId,
            'product_name' => $this->productName,
            'variant_id' => $this->variantId,
            'variant_name' => $this->variantName,
            'sku' => $this->sku,
            'stock' => $this->stock,
            'threshold' => $this->threshold,
            'url' => '/admin',
        ];
    }
}
