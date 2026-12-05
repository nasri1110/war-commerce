<?php

namespace App\Models;

use App\Enums\OrderStatus;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Satu baris riwayat transisi status pesanan (timeline pelacakan pembeli).
 * Baris bersifat append-only: hanya created_at yang dicatat, tidak pernah
 * diubah setelah ditulis.
 */
class OrderStatusHistory extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'order_id',
        'status',
        'note',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => OrderStatus::class,
            'created_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /**
     * Catat status order saat ini sebagai satu entri timeline. Dipanggil
     * dari event Eloquent model Order (created + updated saat status
     * berubah) sehingga semua jalur perubahan status — checkout,
     * pembayaran, persetujuan admin, kedaluwarsa, pengiriman — tercatat
     * dari satu titik pusat tanpa perlu mengubah tiap service.
     */
    public static function recordTransition(Order $order, ?CarbonInterface $at = null, ?string $note = null): self
    {
        return self::create([
            'order_id' => $order->id,
            'status' => $order->status,
            'note' => $note,
            'created_at' => $at ?? now(),
        ]);
    }
}
