<?php

namespace App\Models;

use App\Enums\PaymentStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payment extends Model
{
    /**
     * The raw gateway payload is internal audit data (it can contain the
     * Midtrans signature_key and full transaction details). It must never
     * be serialized into buyer/admin API responses.
     *
     * @var list<string>
     */
    protected $hidden = ['raw_webhook_payload'];

    protected $fillable = [
        'order_id',
        'gateway',
        'external_id',
        'payment_type',
        'bank_code',
        'va_number',
        'qris_string',
        'qris_url',
        'amount',
        'status',
        'raw_webhook_payload',
        'expires_at',
        'paid_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'integer',
            'status' => PaymentStatus::class,
            'raw_webhook_payload' => 'array',
            'expires_at' => 'datetime',
            'paid_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
