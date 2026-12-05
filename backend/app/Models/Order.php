<?php

namespace App\Models;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Order extends Model
{
    protected $fillable = [
        'order_number',
        'user_id',
        'war_event_id',
        'coupon_id',
        'coupon_code',
        'discount_amount',
        'shipping_address_snapshot',
        'courier_code',
        'courier_service',
        'shipping_cost',
        'subtotal',
        'service_fee',
        'total_amount',
        'payment_method',
        'status',
        'tracking_number',
        'notes',
        'rejection_reason',
        'expires_at',
        'paid_at',
        'shipped_at',
        'completed_at',
        'cancelled_at',
    ];

    protected function casts(): array
    {
        return [
            'shipping_address_snapshot' => 'array',
            'shipping_cost' => 'integer',
            'subtotal' => 'integer',
            'service_fee' => 'integer',
            'total_amount' => 'integer',
            'discount_amount' => 'integer',
            'payment_method' => PaymentMethod::class,
            'status' => OrderStatus::class,
            'expires_at' => 'datetime',
            'paid_at' => 'datetime',
            'shipped_at' => 'datetime',
            'completed_at' => 'datetime',
            'cancelled_at' => 'datetime',
        ];
    }

    /**
     * Pencatatan timeline terpusat: setiap order yang dibuat dan setiap
     * perubahan status lewat Eloquent dicatat ke order_status_histories.
     * Semua jalur perubahan status (CheckoutService, PaymentService,
     * OrderExpirationService, WarApprovalService, Admin\OrderController)
     * memakai Order::create / $order->update, jadi event ini menangkap
     * semuanya tanpa mengubah masing-masing service.
     */
    protected static function booted(): void
    {
        static::created(function (Order $order): void {
            OrderStatusHistory::recordTransition($order, $order->created_at);
        });

        static::updated(function (Order $order): void {
            if ($order->wasChanged('status')) {
                OrderStatusHistory::recordTransition($order);
            }
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function warEvent(): BelongsTo
    {
        return $this->belongsTo(WarEvent::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    public function payment(): HasOne
    {
        return $this->hasOne(Payment::class)->latestOfMany();
    }

    public function coupon(): BelongsTo
    {
        return $this->belongsTo(Coupon::class);
    }

    public function couponUsage(): HasOne
    {
        return $this->hasOne(CouponUsage::class);
    }

    public function statusHistories(): HasMany
    {
        return $this->hasMany(OrderStatusHistory::class)
            ->orderBy('created_at')
            ->orderBy('id');
    }
}
