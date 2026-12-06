<?php

namespace App\Models;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\RefundMethod;
use App\Enums\RefundStatus;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\Storage;

class Order extends Model
{
    /**
     * Nomor rekening refund utuh tidak pernah diserialisasi ke API;
     * yang tampil hanya refund_account_number_masked (4 digit terakhir).
     * Kode internal tetap bisa membaca atribut mentahnya untuk panggilan
     * gateway / transfer manual.
     *
     * @var list<string>
     */
    protected $hidden = ['refund_account_number'];

    /** @var list<string> */
    protected $appends = ['refund_account_number_masked', 'manual_proof_url'];

    /**
     * Default atribut agar respons order yang baru dibuat (belum
     * di-refresh dari DB) tetap membawa manual_proof_status 'none'
     * sesuai kontrak API, bukan null.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'manual_proof_status' => 'none',
    ];

    protected $fillable = [
        'order_number',
        'user_id',
        'war_event_id',
        'coupon_id',
        'coupon_code',
        'discount_amount',
        'store_credit_used',
        'shipping_address_snapshot',
        'courier_code',
        'courier_service',
        'shipping_cost',
        'subtotal',
        'service_fee',
        'total_amount',
        'payment_method',
        'status',
        'refund_status',
        'refund_amount',
        'refund_method',
        'refund_reference',
        'refunded_at',
        'refund_account_bank',
        'refund_account_number',
        'refund_account_name',
        'refund_failure_reason',
        'tracking_number',
        'notes',
        'rejection_reason',
        'manual_proof_path',
        'manual_proof_status',
        'manual_proof_uploaded_at',
        'manual_proof_rejection_reason',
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
            'store_credit_used' => 'integer',
            'refund_amount' => 'integer',
            'payment_method' => PaymentMethod::class,
            'status' => OrderStatus::class,
            'refund_status' => RefundStatus::class,
            'refund_method' => RefundMethod::class,
            'expires_at' => 'datetime',
            'paid_at' => 'datetime',
            'shipped_at' => 'datetime',
            'completed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'refunded_at' => 'datetime',
            'manual_proof_uploaded_at' => 'datetime',
        ];
    }

    /**
     * Sisa yang ditagih lewat gateway/COD sesudah saldo toko dipakai:
     * total_amount - store_credit_used (tidak pernah negatif). Inilah
     * nominal charge gateway, nominal Payment, dan nominal yang harus
     * cocok pada webhook settlement.
     */
    public function amountDue(): int
    {
        return max(0, (int) $this->total_amount - (int) $this->store_credit_used);
    }

    /**
     * Path endpoint API terautentikasi untuk melihat bukti transfer
     * manual milik pembeli (file disimpan di disk privat, tidak ada
     * URL publik). Null bila belum ada bukti. Frontend mengambil
     * file ini sebagai blob dengan header Authorization; panel admin
     * memakai endpoint admin-nya sendiri.
     */
    protected function manualProofUrl(): Attribute
    {
        return Attribute::get(function (): ?string {
            $path = (string) ($this->attributes['manual_proof_path'] ?? '');

            if ($path === '') {
                return null;
            }

            return '/api/v1/orders/'.$this->order_number.'/payment-proof';
        });
    }

    /**
     * Lokasi file bukti transfer di disk privat. Fallback ke disk
     * public untuk file lama (sebelum bukti dipindah ke disk privat)
     * agar data dev/lama tetap bisa dibuka lewat endpoint resmi.
     *
     * @return array{disk: string, path: string}|null
     */
    public function resolvePaymentProofFile(): ?array
    {
        $path = (string) ($this->manual_proof_path ?? '');

        if ($path === '') {
            return null;
        }

        if (Storage::disk('local')->exists($path)) {
            return ['disk' => 'local', 'path' => $path];
        }

        if (Storage::disk('public')->exists($path)) {
            return ['disk' => 'public', 'path' => $path];
        }

        return null;
    }

    protected function refundAccountNumberMasked(): Attribute
    {
        return Attribute::get(function (): ?string {
            $number = (string) ($this->attributes['refund_account_number'] ?? '');

            if ($number === '') {
                return null;
            }

            return '****'.substr($number, -4);
        });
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
