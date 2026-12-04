<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class WarEventItem extends Model
{
    protected $fillable = [
        'war_event_id',
        'product_variant_id',
        'war_price',
        'allocated_stock',
        'remaining_stock',
        'max_qty_per_user',
    ];

    protected function casts(): array
    {
        return [
            'war_price' => 'integer',
            'allocated_stock' => 'integer',
            'remaining_stock' => 'integer',
            'max_qty_per_user' => 'integer',
        ];
    }

    public function warEvent(): BelongsTo
    {
        return $this->belongsTo(WarEvent::class);
    }

    public function productVariant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }
}
