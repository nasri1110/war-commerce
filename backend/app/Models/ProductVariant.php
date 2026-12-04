<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ProductVariant extends Model
{
    protected $fillable = [
        'product_id',
        'sku',
        'name',
        'price',
        'weight_gram',
        'stock_regular',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'price' => 'integer',
            'weight_gram' => 'integer',
            'stock_regular' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function warEventItems(): HasMany
    {
        return $this->hasMany(WarEventItem::class);
    }
}
