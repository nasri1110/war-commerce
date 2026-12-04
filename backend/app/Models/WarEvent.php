<?php

namespace App\Models;

use App\Enums\WarEventStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class WarEvent extends Model
{
    protected $fillable = [
        'title',
        'slug',
        'description',
        'banner_url',
        'start_at',
        'end_at',
        'allow_cod',
        'payment_timeout_minutes',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'start_at' => 'datetime',
            'end_at' => 'datetime',
            'allow_cod' => 'boolean',
            'payment_timeout_minutes' => 'integer',
            'status' => WarEventStatus::class,
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(WarEventItem::class);
    }

    public function isLiveNow(): bool
    {
        $now = now();

        return $this->status === WarEventStatus::Active
            && $this->start_at->lte($now)
            && $this->end_at->gte($now);
    }
}
