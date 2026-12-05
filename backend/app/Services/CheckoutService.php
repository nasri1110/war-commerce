<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Exceptions\ApiException;
use App\Jobs\ExpireUnpaidOrderJob;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\UserAddress;
use App\Models\WarEvent;
use App\Models\WarEventItem;
use App\Services\Payment\PaymentService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

class CheckoutService
{
    public function __construct(
        private readonly StoreSettingService $settings,
        private readonly ShippingService $shipping,
        private readonly WarStockService $warStock,
        private readonly PaymentService $paymentService,
        private readonly OrderExpirationService $expirationService,
    ) {}

    public function checkout(
        User $user,
        int $addressId,
        PaymentMethod $paymentMethod,
        string $courierCode,
        string $courierService,
        ?string $bankCode = null,
        ?string $notes = null,
        ?array $cartItemIds = null,
        ?string $idempotencyKey = null,
    ): Order {
        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            $cachedOrderId = Cache::get($this->idempotencyCacheKey($user->id, $idempotencyKey));
            if ($cachedOrderId) {
                $existing = Order::query()->with(['items', 'payment'])->find($cachedOrderId);
                if ($existing) {
                    return $existing;
                }
            }
        }

        // Layer 1: Per-user immediate anti-double-click lock. The TTL must
        // outlive the slowest step inside the lock (the Midtrans charge
        // allows a 12s HTTP timeout), otherwise the lock expires
        // mid-checkout and a second submit can run concurrently.
        $lock = Cache::lock("wardrop:checkout:user:{$user->id}", 30);
        if (! $lock->acquire()) {
            throw new ApiException(
                'Checkout Anda sedang diproses. Mohon tunggu beberapa detik.',
                'CHECKOUT_IN_PROGRESS',
                429,
            );
        }

        $reservedRedisItems = [];

        try {
            $address = UserAddress::query()
                ->where('user_id', $user->id)
                ->findOrFail($addressId);

            if ($paymentMethod === PaymentMethod::Va) {
                $bank = strtolower((string) $bankCode);
                if (! in_array($bank, config('wardrop.supported_va_banks', []), true)) {
                    throw new ApiException('Bank Virtual Account tidak didukung.', 'INVALID_VA_BANK', 422);
                }
                $bankCode = $bank;
            }

            $cart = Cart::query()->where('user_id', $user->id)->first();
            if (! $cart) {
                throw new ApiException('Keranjang belanja Anda kosong.', 'EMPTY_CART', 422);
            }

            $cartItemsQuery = CartItem::query()
                ->where('cart_id', $cart->id)
                ->with(['productVariant.product', 'warEventItem.warEvent']);

            if ($cartItemIds !== null && count($cartItemIds) > 0) {
                $cartItemsQuery->whereIn('id', $cartItemIds);
            }

            $cartItems = $cartItemsQuery->get();
            if ($cartItems->isEmpty()) {
                throw new ApiException('Tidak ada item valid di keranjang untuk di-checkout.', 'EMPTY_CART', 422);
            }

            $warEventIds = $cartItems->pluck('warEventItem.war_event_id')->filter()->unique()->values();
            if ($warEventIds->count() > 1) {
                throw new ApiException(
                    'Item dari dua event war yang berbeda tidak dapat digabung dalam satu checkout.',
                    'MULTIPLE_WAR_EVENTS',
                    422,
                );
            }

            $warEventId = $warEventIds->first();
            /** @var WarEvent|null $warEvent */
            $warEvent = $warEventId ? WarEvent::query()->findOrFail($warEventId) : null;

            if ($warEvent && ! $warEvent->isLiveNow()) {
                throw new ApiException('Sesi War belum dimulai atau sudah berakhir.', 'WAR_NOT_ACTIVE', 422);
            }

            // Compute weight & preliminary subtotal to validate COD rules before locking stock
            $totalWeightGram = 0;
            $preliminarySubtotal = 0;
            foreach ($cartItems as $cartItem) {
                $unitPrice = $cartItem->warEventItem
                    ? $cartItem->warEventItem->war_price
                    : $cartItem->productVariant->price;
                $preliminarySubtotal += $unitPrice * $cartItem->qty;
                $totalWeightGram += $cartItem->productVariant->weight_gram * $cartItem->qty;
            }

            $shippingCost = $this->shipping->resolveRate(
                $address,
                $totalWeightGram,
                $courierCode,
                $courierService,
                $paymentMethod === PaymentMethod::Cod,
            );

            $serviceFee = $this->calculateServiceFee($preliminarySubtotal + $shippingCost, $paymentMethod);
            $preliminaryTotal = $preliminarySubtotal + $shippingCost + $serviceFee;

            if ($paymentMethod === PaymentMethod::Cod) {
                $this->validateCodGuardrails($user, $warEvent, $preliminaryTotal);
            }

            // Layer 2: Fast-fail Redis atomic stock reservation for war items
            foreach ($cartItems as $cartItem) {
                if ($cartItem->war_event_item_id !== null) {
                    $ok = $this->warStock->reserve($cartItem->war_event_item_id, $cartItem->qty);
                    if (! $ok) {
                        throw new ApiException(
                            "Stok war untuk {$cartItem->productVariant->product->name} ({$cartItem->productVariant->name}) baru saja habis.",
                            'OUT_OF_STOCK',
                            409,
                        );
                    }
                    $reservedRedisItems[] = [
                        'id' => $cartItem->war_event_item_id,
                        'qty' => $cartItem->qty,
                    ];
                }
            }

            // Layer 3: Authoritative PostgreSQL ACID transaction with row locks
            $order = DB::transaction(function () use (
                $user,
                $address,
                $cartItems,
                $warEvent,
                $paymentMethod,
                $bankCode,
                $courierCode,
                $courierService,
                $shippingCost,
                $notes,
            ): Order {
                $subtotal = 0;
                $orderLines = [];

                foreach ($cartItems as $cartItem) {
                    if ($cartItem->war_event_item_id !== null) {
                        /** @var WarEventItem $lockedWarItem */
                        $lockedWarItem = WarEventItem::query()
                            ->with(['productVariant.product', 'warEvent'])
                            ->whereKey($cartItem->war_event_item_id)
                            ->lockForUpdate()
                            ->firstOrFail();

                        if (! $lockedWarItem->warEvent->isLiveNow()) {
                            throw new ApiException('Sesi War sudah berakhir.', 'WAR_NOT_ACTIVE', 422);
                        }

                        if ($lockedWarItem->remaining_stock < $cartItem->qty) {
                            throw new ApiException('Stok War tidak mencukupi.', 'OUT_OF_STOCK', 409);
                        }

                        $alreadyPurchased = (int) OrderItem::query()
                            ->where('war_event_item_id', $lockedWarItem->id)
                            ->whereHas('order', function ($q) use ($user): void {
                                $q->where('user_id', $user->id)
                                    ->whereNotIn('status', [OrderStatus::Cancelled->value, OrderStatus::Expired->value]);
                            })
                            ->sum('qty');

                        if (($alreadyPurchased + $cartItem->qty) > $lockedWarItem->max_qty_per_user) {
                            throw new ApiException(
                                "Batas maksimal pembelian war ({$lockedWarItem->max_qty_per_user} pcs/akun) tercapai.",
                                'MAX_QTY_EXCEEDED',
                                422,
                            );
                        }

                        $lockedWarItem->decrement('remaining_stock', $cartItem->qty);
                        $unitPrice = $lockedWarItem->war_price;
                        $variant = $lockedWarItem->productVariant;
                    } else {
                        /** @var ProductVariant $lockedVariant */
                        $lockedVariant = ProductVariant::query()
                            ->with('product')
                            ->whereKey($cartItem->product_variant_id)
                            ->lockForUpdate()
                            ->firstOrFail();

                        if (! $lockedVariant->is_active || ! $lockedVariant->product->is_active) {
                            throw new ApiException('Produk sudah tidak aktif.', 'PRODUCT_INACTIVE', 422);
                        }

                        if ($lockedVariant->stock_regular < $cartItem->qty) {
                            throw new ApiException(
                                "Stok {$lockedVariant->product->name} ({$lockedVariant->name}) tidak mencukupi.",
                                'OUT_OF_STOCK',
                                409,
                            );
                        }

                        $lockedVariant->decrement('stock_regular', $cartItem->qty);
                        $unitPrice = $lockedVariant->price;
                        $variant = $lockedVariant;
                    }

                    $lineTotal = $unitPrice * $cartItem->qty;
                    $subtotal += $lineTotal;

                    $orderLines[] = [
                        'product_variant_id' => $variant->id,
                        'war_event_item_id' => $cartItem->war_event_item_id,
                        'product_name_snapshot' => $variant->product->name,
                        'variant_name_snapshot' => $variant->name,
                        'unit_price' => $unitPrice,
                        'qty' => $cartItem->qty,
                        'line_total' => $lineTotal,
                    ];
                }

                $serviceFee = $this->calculateServiceFee($subtotal + $shippingCost, $paymentMethod);
                $totalAmount = $subtotal + $shippingCost + $serviceFee;

                $timeoutMinutes = $warEvent
                    ? $warEvent->payment_timeout_minutes
                    : (int) $this->settings->get('payment_timeout_minutes', 15);

                $isCod = $paymentMethod === PaymentMethod::Cod;
                $expiresAt = $isCod ? null : now()->addMinutes($timeoutMinutes);

                $order = Order::create([
                    'order_number' => $this->generateOrderNumber($warEvent !== null),
                    'user_id' => $user->id,
                    'war_event_id' => $warEvent?->id,
                    'shipping_address_snapshot' => $address->toSnapshot(),
                    'courier_code' => strtolower($courierCode),
                    'courier_service' => strtoupper($courierService),
                    'shipping_cost' => $shippingCost,
                    'subtotal' => $subtotal,
                    'service_fee' => $serviceFee,
                    'total_amount' => $totalAmount,
                    'payment_method' => $paymentMethod,
                    'status' => $isCod ? OrderStatus::Processing : OrderStatus::PendingPayment,
                    'notes' => $notes,
                    'expires_at' => $expiresAt,
                ]);

                foreach ($orderLines as $line) {
                    $order->items()->create($line);
                }

                // Clear checked-out cart items
                CartItem::query()->whereIn('id', $cartItems->pluck('id'))->delete();

                // Create the pending payment record only. The external gateway
                // charge runs after this transaction commits (see below) so row
                // locks are never held during an HTTP call to the gateway.
                $this->paymentService->createPendingForOrder($order, $paymentMethod, $bankCode);

                return $order->load(['items', 'payment', 'warEvent']);
            });

            if ($paymentMethod !== PaymentMethod::Cod) {
                try {
                    $this->paymentService->chargePendingPayment($order, $paymentMethod, $bankCode);
                    $order->load('payment');
                } catch (Throwable $e) {
                    // Gateway charge failed after commit: cancel the order and
                    // restore stock so nothing is left half-reserved.
                    $this->expirationService->releaseOrder($order->id, OrderStatus::Cancelled);
                    $reservedRedisItems = [];

                    throw $e;
                }
            }

            if ($order->expires_at !== null) {
                ExpireUnpaidOrderJob::dispatch($order->id)->delay($order->expires_at);
            }

            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                Cache::put(
                    $this->idempotencyCacheKey($user->id, $idempotencyKey),
                    $order->id,
                    now()->addMinutes(10),
                );
            }

            return $order;
        } catch (Throwable $e) {
            foreach ($reservedRedisItems as $reserved) {
                $this->warStock->release($reserved['id'], $reserved['qty']);
            }

            throw $e;
        } finally {
            $lock->release();
        }
    }

    private function validateCodGuardrails(User $user, ?WarEvent $warEvent, int $totalAmount): void
    {
        $freshUser = User::query()->findOrFail($user->id);

        if (! (bool) $this->settings->get('cod_enabled_global', true)) {
            throw new ApiException('Metode COD sedang dinonaktifkan oleh toko.', 'COD_DISABLED', 422);
        }

        if ($freshUser->is_cod_blocked) {
            throw new ApiException(
                'Akses COD pada akun Anda dibatasi karena riwayat pembatalan sebelumnya.',
                'COD_USER_BLOCKED',
                403,
            );
        }

        if ($freshUser->email_verified_at === null || empty($freshUser->phone)) {
            throw new ApiException(
                'Akun harus terverifikasi dan memiliki nomor telepon aktif untuk menggunakan COD.',
                'COD_VERIFICATION_REQUIRED',
                422,
            );
        }

        if ($warEvent !== null) {
            $globalWarCod = (bool) $this->settings->get('cod_allowed_during_war', false);
            if (! $globalWarCod || ! $warEvent->allow_cod) {
                throw new ApiException(
                    'Pembayaran COD tidak tersedia untuk event War ini. Gunakan QRIS atau Virtual Account.',
                    'COD_NOT_ALLOWED_FOR_WAR',
                    422,
                );
            }
        }

        $maxCodAmount = (int) $this->settings->get('cod_max_amount', 500000);
        if ($totalAmount > $maxCodAmount) {
            throw new ApiException(
                'Total belanja melebihi batas maksimal COD (Rp '.number_format($maxCodAmount, 0, ',', '.').').',
                'COD_MAX_AMOUNT_EXCEEDED',
                422,
            );
        }
    }

    private function calculateServiceFee(int $baseAmount, PaymentMethod $method): int
    {
        return match ($method) {
            PaymentMethod::Qris => (int) round($baseAmount * ((float) $this->settings->get('service_fee_qris_percent', 0.7) / 100)),
            PaymentMethod::Va => (int) $this->settings->get('service_fee_va_flat', 4500),
            PaymentMethod::Cod => 0,
        };
    }

    private function generateOrderNumber(bool $isWar): string
    {
        $prefix = $isWar ? 'WAR' : 'REG';

        return sprintf('%s-%s-%s', $prefix, now()->format('Ymd'), strtoupper(Str::random(6)));
    }

    private function idempotencyCacheKey(int $userId, string $key): string
    {
        return 'wardrop:idempotency:'.$userId.':'.hash('sha256', $key);
    }
}
