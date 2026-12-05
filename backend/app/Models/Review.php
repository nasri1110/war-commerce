<?php

namespace App\Models;

use App\Enums\ReviewStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Review extends Model
{
    protected $fillable = [
        'user_id',
        'product_id',
        'order_item_id',
        'rating',
        'body',
        'image_url',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'rating' => 'integer',
            'status' => ReviewStatus::class,
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }

    /**
     * Hanya ulasan yang boleh tampil ke publik dan dihitung dalam
     * ringkasan rating produk.
     *
     * @param  Builder<Review>  $query
     * @return Builder<Review>
     */
    public function scopeVisible(Builder $query): Builder
    {
        return $query->where('status', ReviewStatus::Visible->value);
    }

    /**
     * Nama pembeli untuk tampilan publik: kata pertama utuh, kata
     * berikutnya hanya inisial + "***" (mis. "Budi Santoso" ->
     * "Budi S***"). Nama satu kata disisakan 2 huruf pertama.
     * Nama lengkap hanya terlihat oleh pemilik ulasan dan admin.
     */
    public static function maskBuyerName(?string $name): string
    {
        $name = trim((string) $name);
        if ($name === '') {
            return 'Pembeli';
        }

        $words = preg_split('/\s+/u', $name) ?: [];
        $first = $words[0];

        if (count($words) === 1) {
            return mb_strlen($first) <= 2 ? $first.'***' : mb_substr($first, 0, 2).'***';
        }

        return $first.' '.mb_substr($words[1], 0, 1).'***';
    }
}
