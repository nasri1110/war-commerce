<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Exceptions\ApiException;
use App\Jobs\ExpireUnpaidOrderJob;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\Coupon;
use App\Models\CouponUsage;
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
        private readonly OrderNotificationService $notifications,
        private readonly CouponService $couponService,
        private readonly WalletService $wallet,
        private readonly LowStockNotifier $lowStock,
        private readonly CheckoutIdempotencyService $idempotency,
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
        ?string $couponCode = null,
        bool $useStoreCredit = false,
    ): Order {
        $claim = $this->idempotency->claim($user, $idempotencyKey, $this->idempotency->requestHash([
            'address_id' => $addressId,
            'payment_method' => $paymentMethod->value,
            'bank_code' => $bankCode !== null ? strtolower($bankCode) : null,
            'courier_code' => strtolower($courierCode),
            'courier_service' => strtoupper($courierService),
            'notes' => $notes,
            'cart_item_ids' => $cartItemIds,
            'coupon_code' => $couponCode !== null ? strtoupper(trim($couponCode)) : null,
            'use_store_credit' => $useStoreCredit,
        ]));

        if ($claim['replay'] !== null) {
            return $claim['replay'];
        }

        $idempotencyRecord = $claim['record'];
        $reservedRedisItems = [];
        $lock = null;

        try {
            // Saklar metode pembayaran (payment_{method}_enabled): metode
            // yang dimatikan owner ditolak sebelum stok apa pun di-reserve.
            // Guardrail COD lama (cod_enabled_global dll.) tetap berlaku
            // di validateCodGuardrails.
            $this->assertPaymentMethodEnabled($paymentMethod);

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

            // Gerbang verifikasi nomor HP untuk item war (default nonaktif di
            // StoreSettings): bila aktif, checkout yang berisi item war —
            // mode direct maupun persetujuan admin — ditolak sebelum stok
            // apa pun di-reserve bila nomor HP user belum terverifikasi.
            // Checkout katalog reguler (tanpa item war) tidak terpengaruh.
            if ($warEvent !== null && (bool) $this->settings->get('require_phone_verification_for_war', false)) {
                $freshUser = User::query()->findOrFail($user->id);
                if ($freshUser->phone_verified_at === null) {
                    throw new ApiException(
                        'Nomor HP Anda belum terverifikasi. Verifikasi nomor HP dengan kode OTP untuk melanjutkan checkout rilis ini.',
                        'PHONE_NOT_VERIFIED',
                        422,
                    );
                }
            }

            // Mode persetujuan admin: checkout tidak me-reserve stok dan tidak
            // charge pembayaran — order masuk antrean pending_approval dan
            // stok/charge baru terjadi saat admin approve (WarApprovalService).
            $isApprovalMode = $warEvent !== null && $warEvent->isApprovalMode();

            if ($isApprovalMode && $cartItems->contains(fn (CartItem $item): bool => $item->war_event_item_id === null)) {
                // Item reguler akan mengunci stok katalog selama order menunggu
                // persetujuan yang waktunya tidak pasti; rilis persetujuan
                // admin hanya boleh berisi item rilis itu sendiri.
                throw new ApiException(
                    'Checkout rilis persetujuan admin hanya dapat berisi item rilis. Pisahkan produk reguler ke checkout terpisah.',
                    'APPROVAL_WAR_ONLY',
                    422,
                );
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

            // Estimasi diskon kupon (tanpa lock) hanya untuk pemeriksaan
            // awal COD agar batas maksimum COD menilai total setelah
            // diskon. Validasi otoritatif + konsumsi kuota tetap terjadi
            // di dalam transaksi checkout dengan lockForUpdate.
            $normalizedCouponCode = $this->couponService->normalizeCode($couponCode);
            $preliminaryDiscount = 0;
            if ($normalizedCouponCode !== null) {
                $preliminaryCoupon = Coupon::query()->where('code', $normalizedCouponCode)->first();
                if ($preliminaryCoupon) {
                    $preliminaryDiscount = $this->couponService->calculateDiscount($preliminaryCoupon, $preliminarySubtotal);
                }
            }

            // Service fee dihitung dari (subtotal - diskon + ongkir).
            $serviceFee = $this->calculateServiceFee($preliminarySubtotal - $preliminaryDiscount + $shippingCost, $paymentMethod);
            $preliminaryTotal = $preliminarySubtotal - $preliminaryDiscount + $shippingCost + $serviceFee;

            if ($paymentMethod === PaymentMethod::Cod) {
                $this->validateCodGuardrails($user, $warEvent, $preliminaryTotal);
            }

            // Layer 2: Fast-fail Redis atomic stock reservation for war items.
            // Mode persetujuan admin melewati layer ini: stok war tidak
            // di-reserve saat masuk antrean, baru saat admin approve.
            foreach ($isApprovalMode ? [] : $cartItems as $cartItem) {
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

            // Varian reguler yang stoknya dikurangi di dalam transaksi;
            // peringatan stok menipis dievaluasi setelah commit (lihat
            // LowStockNotifier) agar rollback tidak mengirim peringatan
            // untuk penurunan stok yang tidak pernah terjadi.
            $lowStockVariantIds = [];

            // Layer 3: Authoritative PostgreSQL ACID transaction with row locks
            $order = DB::transaction(function () use (
                $user,
                $address,
                $cartItems,
                $warEvent,
                $isApprovalMode,
                $paymentMethod,
                $bankCode,
                $courierCode,
                $courierService,
                $shippingCost,
                $notes,
                $normalizedCouponCode,
                $useStoreCredit,
                $idempotencyRecord,
                &$lowStockVariantIds,
            ): Order {
                if ($isApprovalMode) {
                    // Satu pembeli hanya boleh punya satu order yang menunggu
                    // persetujuan per event war; CO ulang ditolak rapi (bukan
                    // menggandakan antrean). Dicek di dalam transaksi agar
                    // dua submit bersamaan tidak lolos berdua.
                    $alreadyQueued = Order::query()
                        ->where('user_id', $user->id)
                        ->where('war_event_id', $warEvent->id)
                        ->where('status', OrderStatus::PendingApproval->value)
                        ->exists();

                    if ($alreadyQueued) {
                        throw new ApiException(
                            'Anda sudah berada di antrean persetujuan untuk rilis ini. Pantau status pesanan Anda.',
                            'ALREADY_IN_QUEUE',
                            409,
                        );
                    }
                }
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

                        if (! $isApprovalMode && $lockedWarItem->remaining_stock < $cartItem->qty) {
                            throw new ApiException('Stok War tidak mencukupi.', 'OUT_OF_STOCK', 409);
                        }

                        $alreadyPurchased = (int) OrderItem::query()
                            ->where('war_event_item_id', $lockedWarItem->id)
                            ->whereHas('order', function ($q) use ($user): void {
                                $q->where('user_id', $user->id)
                                    ->whereNotIn('status', [OrderStatus::Cancelled->value, OrderStatus::Expired->value, OrderStatus::Rejected->value]);
                            })
                            ->sum('qty');

                        if (($alreadyPurchased + $cartItem->qty) > $lockedWarItem->max_qty_per_user) {
                            throw new ApiException(
                                "Batas maksimal pembelian war ({$lockedWarItem->max_qty_per_user} pcs/akun) tercapai.",
                                'MAX_QTY_EXCEEDED',
                                422,
                            );
                        }

                        if ($isApprovalMode) {
                            // Antrean dibatasi per item war agar tidak meledak;
                            // stok TIDAK dikurangi di sini (baru saat approve).
                            $queueMax = (int) config('wardrop.approval_queue_max', 50);
                            $queuedCount = Order::query()
                                ->where('status', OrderStatus::PendingApproval->value)
                                ->whereHas('items', fn ($q) => $q->where('war_event_item_id', $lockedWarItem->id))
                                ->count();

                            if ($queuedCount >= $queueMax) {
                                throw new ApiException(
                                    'Antrean persetujuan untuk rilis ini sudah penuh.',
                                    'APPROVAL_QUEUE_FULL',
                                    422,
                                );
                            }
                        } else {
                            $lockedWarItem->decrement('remaining_stock', $cartItem->qty);
                        }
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
                        $lowStockVariantIds[] = (int) $lockedVariant->id;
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

                // Kupon divalidasi + dikonsumsi di dalam transaksi yang
                // sama dengan reserve stok. Baris kupon dikunci
                // (lockForUpdate) setelah lock stok agar urutan lock
                // konsisten antar-checkout. Kuota dikonsumsi saat order
                // dibuat — termasuk mode persetujuan admin (order masih
                // pending_approval) — dan dikembalikan bila order
                // dibatalkan/kedaluwarsa/ditolak.
                $discountAmount = 0;
                $lockedCoupon = null;
                if ($normalizedCouponCode !== null) {
                    $lockedCoupon = Coupon::query()
                        ->where('code', $normalizedCouponCode)
                        ->lockForUpdate()
                        ->first();

                    if (! $lockedCoupon) {
                        throw new ApiException('Kode kupon tidak ditemukan.', 'COUPON_NOT_FOUND', 422);
                    }

                    $hasWarItems = $cartItems->contains(fn (CartItem $item): bool => $item->war_event_item_id !== null);
                    $discountAmount = $this->couponService->validateAndCalculate(
                        $lockedCoupon,
                        $user,
                        $subtotal,
                        $hasWarItems,
                    );
                }

                // Total = subtotal - diskon + ongkir + service fee, dengan
                // service fee dihitung dari (subtotal - diskon + ongkir).
                // Charge gateway memakai total_amount ini (sudah setelah
                // diskon) lewat PaymentService::chargePendingPayment.
                $serviceFee = $this->calculateServiceFee($subtotal - $discountAmount + $shippingCost, $paymentMethod);
                $totalAmount = $subtotal - $discountAmount + $shippingCost + $serviceFee;

                $timeoutMinutes = $warEvent
                    ? $warEvent->payment_timeout_minutes
                    : (int) $this->settings->get('payment_timeout_minutes', 15);

                // Transfer manual: timeout event hanya dipakai bila
                // admin mengaturnya secara khusus (nilai schema
                // default 15 dianggap "tidak diatur"); selain itu
                // setting manual_transfer_timeout_minutes (1440).
                if ($paymentMethod === PaymentMethod::ManualTransfer) {
                    $eventTimeout = $warEvent?->payment_timeout_minutes;
                    $timeoutMinutes = ($eventTimeout !== null && (int) $eventTimeout !== 15)
                        ? (int) $eventTimeout
                        : (int) $this->settings->get('manual_transfer_timeout_minutes', 1440);
                }

                $isCod = $paymentMethod === PaymentMethod::Cod;

                // Saldo toko dipakai di dalam transaksi yang sama dengan
                // reserve stok + kupon. Baris user dikunci setelah lock
                // stok/kupon agar urutan lock konsisten; nominal yang
                // dipakai adalah min(saldo, total) sehingga saldo tidak
                // pernah minus walau dua checkout berjalan bersamaan
                // (checkout per user juga sudah diserialkan Cache lock).
                $storeCreditUsed = 0;
                if ($useStoreCredit && $totalAmount > 0) {
                    /** @var User $lockedUser */
                    $lockedUser = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
                    $storeCreditUsed = min((int) $lockedUser->store_credit_balance, $totalAmount);
                }

                $amountDue = $totalAmount - $storeCreditUsed;
                $paidByStoreCredit = $storeCreditUsed > 0 && $amountDue === 0;

                // Mode persetujuan admin: batas bayar belum berjalan — timer
                // baru dimulai saat admin approve (WarApprovalService).
                $expiresAt = ($isCod || $isApprovalMode || $paidByStoreCredit)
                    ? null
                    : now()->addMinutes($timeoutMinutes);

                $order = Order::create([
                    'order_number' => $this->generateOrderNumber($warEvent !== null),
                    'user_id' => $user->id,
                    'war_event_id' => $warEvent?->id,
                    'coupon_id' => $lockedCoupon?->id,
                    'coupon_code' => $lockedCoupon?->code,
                    'discount_amount' => $discountAmount,
                    'store_credit_used' => $storeCreditUsed,
                    'shipping_address_snapshot' => $address->toSnapshot(),
                    'courier_code' => strtolower($courierCode),
                    'courier_service' => strtoupper($courierService),
                    'shipping_cost' => $shippingCost,
                    'subtotal' => $subtotal,
                    'service_fee' => $serviceFee,
                    'total_amount' => $totalAmount,
                    // Lunas penuh dengan saldo dicatat sebagai metode
                    // store_credit; sebagian tetap metode pilihan pembeli
                    // (sisa ditagih lewat metode itu).
                    'payment_method' => $paidByStoreCredit ? PaymentMethod::StoreCredit : $paymentMethod,
                    'status' => $isApprovalMode
                        ? OrderStatus::PendingApproval
                        : ($paidByStoreCredit
                            ? OrderStatus::Paid
                            : ($isCod ? OrderStatus::Processing : OrderStatus::PendingPayment)),
                    'notes' => $notes,
                    'expires_at' => $expiresAt,
                    'paid_at' => ($paidByStoreCredit && ! $isApprovalMode) ? now() : null,
                ]);

                // Kaitkan order ke klaim idempotensi di transaksi yang
                // sama. Bila proses mati setelah commit/charge, retry
                // menemukan order ini dan tidak membuat order kedua.
                $this->idempotency->attachOrder($idempotencyRecord, $order);

                if ($storeCreditUsed > 0) {
                    $this->wallet->debit(
                        $user,
                        $storeCreditUsed,
                        \App\Enums\WalletTransactionType::Checkout,
                        $order,
                        'Pembayaran pesanan '.$order->order_number.' dengan saldo toko',
                    );
                }

                foreach ($orderLines as $line) {
                    $order->items()->create($line);
                }

                if ($lockedCoupon !== null) {
                    $lockedCoupon->increment('used_count');
                    CouponUsage::create([
                        'coupon_id' => $lockedCoupon->id,
                        'user_id' => $user->id,
                        'order_id' => $order->id,
                        'discount_amount' => $discountAmount,
                    ]);
                }

                // Clear checked-out cart items
                CartItem::query()->whereIn('id', $cartItems->pluck('id'))->delete();

                // Create the pending payment record only. The external gateway
                // charge runs after this transaction commits (see below) so row
                // locks are never held during an HTTP call to the gateway.
                $this->paymentService->createPendingForOrder($order, $paymentMethod, $bankCode);

                return $order->load(['items', 'payment', 'warEvent']);
            });

            // Mode persetujuan admin tidak charge apa pun di sini; charge
            // dibuat saat admin approve. Record pembayaran pending sudah
            // dibuat di dalam transaksi (menyimpan metode + bank pilihan).
            // Order lunas penuh dengan saldo toko juga tidak di-charge.
            // Transfer manual tidak pernah di-charge ke gateway: pembeli
            // mentransfer sendiri lalu mengunggah bukti untuk
            // dikonfirmasi admin.
            if (! $isApprovalMode && $paymentMethod !== PaymentMethod::Cod && $paymentMethod !== PaymentMethod::ManualTransfer && $order->amountDue() > 0) {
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

            $this->idempotency->complete($idempotencyRecord, $order);

            // Peringatan stok menipis untuk varian reguler yang stoknya
            // baru berkurang. Dijalankan setelah transaksi commit dan
            // charge gateway berhasil (charge gagal membatalkan order +
            // mengembalikan stok lewat releaseOrder, yang mengevaluasi
            // ulang penandanya di sana). Kegagalan evaluasi ditelan
            // LowStockNotifier, tidak menggagalkan checkout.
            if ($lowStockVariantIds !== []) {
                $this->lowStock->checkVariants($lowStockVariantIds);
            }

            // Order antrean persetujuan baru: beri tahu admin + owner.
            // Pengiriman dibungkus OrderNotificationService (try/catch),
            // jadi kegagalan notifikasi tidak menggagalkan checkout.
            if ($isApprovalMode) {
                $this->notifications->notifyAdminsNewApproval($order);
            }

            // Lunas penuh dengan saldo toko (mode direct): beri tahu
            // pembeli pembayaran diterima, pola yang sama seperti
            // PaymentService::markAsPaid.
            if (! $isApprovalMode && $order->status === OrderStatus::Paid) {
                $this->notifications->notifyBuyerPaid($order);
            }

            return $order;
        } catch (Throwable $e) {
            foreach ($reservedRedisItems as $reserved) {
                $this->warStock->release($reserved['id'], $reserved['qty']);
            }

            // Kegagalan yang sudah pasti tidak menghasilkan checkout
            // sukses boleh dicoba lagi dengan kunci yang sama. Record
            // completed tidak pernah diturunkan menjadi failed.
            $this->idempotency->fail($idempotencyRecord);

            throw $e;
        } finally {
            $lock?->release();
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

    /**
     * Tolak checkout bila metode pembayaran dimatikan owner lewat
     * setting payment_{method}_enabled. StoreCredit bukan input
     * pembeli (hanya ditulis server) sehingga tidak pernah dicek.
     */
    private function assertPaymentMethodEnabled(PaymentMethod $method): void
    {
        $settingKey = match ($method) {
            PaymentMethod::Qris => 'payment_qris_enabled',
            PaymentMethod::Va => 'payment_va_enabled',
            PaymentMethod::Cod => 'payment_cod_enabled',
            PaymentMethod::ManualTransfer => 'payment_manual_transfer_enabled',
            PaymentMethod::StoreCredit => null,
        };

        if ($settingKey !== null && ! (bool) $this->settings->get($settingKey, true)) {
            throw new ApiException(
                'Metode pembayaran ini sedang tidak tersedia.',
                'PAYMENT_METHOD_DISABLED',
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
            PaymentMethod::ManualTransfer => 0,
            // Tidak pernah dipilih pembeli di checkout (fee dihitung dari
            // metode pilihan sebelum saldo diterapkan); case ini hanya
            // menjaga match tetap exhaustif.
            PaymentMethod::StoreCredit => 0,
        };
    }

    private function generateOrderNumber(bool $isWar): string
    {
        $prefix = $isWar ? 'WAR' : 'REG';

        return sprintf('%s-%s-%s', $prefix, now()->format('Ymd'), strtoupper(Str::random(6)));
    }
}
