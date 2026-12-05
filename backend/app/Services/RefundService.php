<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Enums\RefundMethod;
use App\Enums\RefundStatus;
use App\Enums\WalletTransactionType;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\User;
use App\Models\WalletTransaction;
use App\Services\Payment\PaymentService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Refund order yang sudah lunas tetapi belum dikirim.
 *
 * Kebijakan (tetap):
 * - Hanya order paid/processing yang belum shipped/completed.
 * - Nominal refund = total_amount penuh (termasuk ongkir).
 * - QRIS -> gateway ke sumber asal; VA -> gateway ke rekening pembeli;
 *   COD lunas -> pilihan pembeli (transfer manual / saldo toko);
 *   order lunas penuh dengan saldo toko -> kembali ke saldo toko.
 * - Porsi saldo toko pada order campuran (sebagian saldo + sebagian
 *   gateway/COD) selalu kembali ke saldo toko; gateway/transfer manual
 *   hanya mengembalikan sisa amountDue().
 *
 * Urutan proses mengikuti pola charge yang ada: klaim refund_status
 * dalam transaksi (lockForUpdate), panggilan gateway di LUAR transaksi,
 * finalisasi dalam transaksi, lalu order dibatalkan lewat
 * OrderExpirationService::releaseOrder() agar stok + kuota kupon +
 * saldo kembali lewat jalur cancel yang sudah ada (tidak dobel).
 */
class RefundService
{
    public function __construct(
        private readonly PaymentService $paymentService,
        private readonly OrderExpirationService $expirationService,
        private readonly WalletService $wallet,
        private readonly AuditLogService $audit,
        private readonly OrderNotificationService $notifications,
    ) {}

    /**
     * Pembeli mengisi rekening tujuan refund (VA, atau COD yang memilih
     * transfer manual). Hanya untuk order sendiri (di-scope controller).
     *
     * @param  array{bank: string, account_number: string, account_name: string}  $account
     */
    public function submitRefundAccount(User $buyer, Order $order, array $account): Order
    {
        $updated = DB::transaction(function () use ($order, $account): Order {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();

            // Cek settled lebih dulu: order yang sudah completed refund
            // berstatus cancelled, dan kode yang tepat untuknya adalah
            // REFUND_ALREADY_COMPLETED, bukan REFUND_NOT_ELIGIBLE.
            $this->assertRefundNotSettled($locked);
            $this->assertRefundableState($locked);

            // Transfer manual diperlakukan seperti COD: refund-nya
            // tidak lewat gateway, jadi pembeli boleh mengisi
            // rekening tujuan (bila memilih jalur transfer manual).
            if (! in_array($locked->payment_method, [PaymentMethod::Va, PaymentMethod::Cod, PaymentMethod::ManualTransfer], true)) {
                throw new ApiException(
                    'Refund pesanan ini tidak memerlukan rekening tujuan.',
                    'REFUND_ACCOUNT_NOT_REQUIRED',
                    422,
                );
            }

            $locked->update([
                'refund_account_bank' => strtolower(trim($account['bank'])),
                'refund_account_number' => preg_replace('/\D+/', '', $account['account_number']),
                'refund_account_name' => trim($account['account_name']),
                'refund_status' => $locked->refund_status === RefundStatus::None
                    ? RefundStatus::Pending
                    : $locked->refund_status,
            ]);

            return $locked->fresh(['items', 'payment']);
        });

        $this->audit->record(
            $buyer,
            'order.refund_account_submitted',
            Order::class,
            $updated->id,
            null,
            [
                'order_number' => $updated->order_number,
                'refund_account_bank' => $updated->refund_account_bank,
                'refund_account_number_masked' => $updated->refund_account_number_masked,
                'refund_account_name' => $updated->refund_account_name,
            ],
        );

        return $updated;
    }

    /**
     * Pembeli COD / transfer manual memilih jalur refund sebelum
     * admin memproses: manual_transfer (ke rekening) atau
     * store_credit (saldo toko).
     */
    public function submitRefundChoice(User $buyer, Order $order, RefundMethod $choice): Order
    {
        $updated = DB::transaction(function () use ($order, $choice): Order {
            /** @var Order $locked */
            $locked = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();

            // Cek settled lebih dulu: order yang sudah completed refund
            // berstatus cancelled, dan kode yang tepat untuknya adalah
            // REFUND_ALREADY_COMPLETED, bukan REFUND_NOT_ELIGIBLE.
            $this->assertRefundNotSettled($locked);
            $this->assertRefundableState($locked);

            if (! in_array($locked->payment_method, [PaymentMethod::Cod, PaymentMethod::ManualTransfer], true)) {
                throw new ApiException(
                    'Pilihan jalur refund hanya berlaku untuk pesanan COD dan transfer manual.',
                    'REFUND_CHOICE_NOT_APPLICABLE',
                    422,
                );
            }

            $locked->update([
                'refund_method' => $choice,
                'refund_status' => $locked->refund_status === RefundStatus::None
                    ? RefundStatus::Pending
                    : $locked->refund_status,
            ]);

            return $locked->fresh(['items', 'payment']);
        });

        $this->audit->record(
            $buyer,
            'order.refund_choice_submitted',
            Order::class,
            $updated->id,
            null,
            [
                'order_number' => $updated->order_number,
                'refund_method' => $choice->value,
            ],
        );

        return $updated;
    }

    /**
     * Admin memproses refund satu order. Kegagalan gateway tidak
     * melempar error HTTP: order dikembalikan dengan
     * refund_status=failed + refund_failure_reason agar admin bisa
     * retry dengan memanggil endpoint yang sama.
     */
    public function process(int $orderId, User $admin, ?string $reason = null, ?string $manualReference = null): Order
    {
        // Fase A: klaim refund di dalam transaksi (lock order + cek
        // refund_status) agar refund tidak bisa diproses dua kali.
        $claimed = DB::transaction(function () use ($orderId): Order {
            /** @var Order $locked */
            $locked = Order::query()->with('payment')->whereKey($orderId)->lockForUpdate()->firstOrFail();

            // Cek settled lebih dulu: order yang sudah completed refund
            // berstatus cancelled, dan kode yang tepat untuknya adalah
            // REFUND_ALREADY_COMPLETED, bukan REFUND_NOT_ELIGIBLE.
            $this->assertRefundNotSettled($locked);
            $this->assertRefundableState($locked);

            $method = $this->resolveRefundMethod($locked);

            $locked->update([
                'refund_status' => RefundStatus::Processing,
                'refund_amount' => (int) $locked->total_amount,
                'refund_method' => $method,
                'refund_failure_reason' => null,
            ]);

            return $locked->fresh(['items', 'payment']);
        });

        $this->audit->record(
            $admin,
            'order.refund_processing',
            Order::class,
            $claimed->id,
            ['refund_status' => RefundStatus::None->value],
            [
                'order_number' => $claimed->order_number,
                'refund_status' => RefundStatus::Processing->value,
                'refund_amount' => (int) $claimed->refund_amount,
                'refund_method' => $claimed->refund_method->value,
                'reason' => $reason,
            ],
        );
        $this->notifications->notifyBuyerRefund($claimed);

        // Fase B: eksekusi jalur refund. Panggilan gateway berjalan di
        // luar transaksi DB (pola yang sama seperti charge).
        try {
            $reference = match ($claimed->refund_method) {
                RefundMethod::Gateway => $this->paymentService->gateway()->refund(
                    $claimed,
                    $claimed->amountDue(),
                    $claimed->payment_method === PaymentMethod::Va ? $this->bankAccountOf($claimed) : null,
                )['refund_id'],
                RefundMethod::ManualTransfer => $manualReference !== null && trim($manualReference) !== ''
                    ? trim($manualReference)
                    : 'MANUAL-'.strtoupper(Str::random(10)),
                RefundMethod::StoreCredit => 'SC-REFUND-'.$claimed->order_number,
            };
        } catch (Throwable $e) {
            $failed = DB::transaction(function () use ($orderId, $e): Order {
                /** @var Order $locked */
                $locked = Order::query()->whereKey($orderId)->lockForUpdate()->firstOrFail();

                if ($locked->refund_status === RefundStatus::Processing) {
                    $locked->update([
                        'refund_status' => RefundStatus::Failed,
                        'refund_failure_reason' => $e->getMessage(),
                    ]);
                }

                return $locked->fresh(['items', 'payment']);
            });

            $this->audit->record(
                $admin,
                'order.refund_failed',
                Order::class,
                $failed->id,
                ['refund_status' => RefundStatus::Processing->value],
                [
                    'order_number' => $failed->order_number,
                    'refund_status' => RefundStatus::Failed->value,
                    'refund_failure_reason' => $failed->refund_failure_reason,
                ],
            );
            $this->notifications->notifyBuyerRefund($failed);

            return $failed;
        }

        // Fase C: finalisasi + kredit saldo (bila ada) dalam transaksi,
        // lalu batalkan order lewat jalur cancel yang ada.
        return $this->finalizeCompleted($claimed->id, $reference, $admin);
    }

    /**
     * Webhook refund gateway (transaction_status refund/partial_refund).
     * Idempoten: refund yang sudah completed tidak diproses ulang.
     * Signature sudah diverifikasi PaymentService sebelum masuk sini.
     */
    public function handleGatewayRefundWebhook(Order $order, array $payload): Order
    {
        $reference = (string) ($payload['refund_key'] ?? $payload['transaction_id'] ?? '');

        $locked = DB::transaction(function () use ($order, $reference): Order {
            /** @var Order $locked */
            $locked = Order::query()->with('payment')->whereKey($order->id)->lockForUpdate()->firstOrFail();

            if ($locked->refund_status === RefundStatus::Completed) {
                return $locked;
            }

            if (in_array($locked->status, [OrderStatus::Shipped, OrderStatus::Completed], true)) {
                // Refund dari dashboard gateway untuk order yang sudah
                // dikirim tidak membatalkan order di sini; catat saja.
                Log::warning('Webhook refund untuk order shipped/completed diabaikan.', [
                    'order_number' => $locked->order_number,
                    'status' => $locked->status->value,
                ]);

                return $locked;
            }

            $locked->update([
                'refund_status' => RefundStatus::Processing,
                'refund_amount' => $locked->refund_amount ?? (int) $locked->total_amount,
                'refund_method' => $locked->refund_method ?? RefundMethod::Gateway,
                'refund_reference' => $reference !== '' ? $reference : $locked->refund_reference,
            ]);

            return $locked->fresh(['items', 'payment']);
        });

        if ($locked->refund_status === RefundStatus::Completed
            || in_array($locked->status, [OrderStatus::Shipped, OrderStatus::Completed], true)) {
            return $locked->fresh(['items', 'payment']);
        }

        return $this->finalizeCompleted(
            $locked->id,
            $reference !== '' ? $reference : ('GW-REFUND-'.$locked->order_number),
            null,
        );
    }

    /**
     * Selesaikan refund yang berstatus processing: tandai completed,
     * kreditkan porsi saldo ke saldo toko, batalkan order lewat
     * releaseOrder (stok + kuota kupon kembali), tandai payment
     * refunded, audit + notifikasi. Aman dipanggil ulang (no-op bila
     * sudah completed).
     */
    private function finalizeCompleted(int $orderId, string $reference, ?User $actor): Order
    {
        $finalized = DB::transaction(function () use ($orderId, $reference): Order {
            /** @var Order $locked */
            $locked = Order::query()->with(['payment', 'user'])->whereKey($orderId)->lockForUpdate()->firstOrFail();

            if ($locked->refund_status === RefundStatus::Completed) {
                return $locked->fresh(['items', 'payment']);
            }

            $locked->update([
                'refund_status' => RefundStatus::Completed,
                'refund_amount' => $locked->refund_amount ?? (int) $locked->total_amount,
                'refund_reference' => $reference,
                'refunded_at' => now(),
                'refund_failure_reason' => null,
            ]);

            // Kredit saldo dilakukan SEBELUM releaseOrder agar
            // WalletService::releaseForOrder menemukan sisa bersih 0
            // dan tidak mengembalikan porsi saldo dua kali.
            if ($locked->refund_method === RefundMethod::StoreCredit) {
                $this->wallet->credit(
                    $locked->user,
                    (int) $locked->refund_amount,
                    WalletTransactionType::Refund,
                    $locked,
                    'Refund pesanan '.$locked->order_number.' ke saldo toko',
                );
            } elseif ((int) $locked->store_credit_used > 0) {
                $net = (int) WalletTransaction::query()->where('order_id', $locked->id)->sum('amount');
                if ($net < 0) {
                    $this->wallet->credit(
                        $locked->user,
                        -$net,
                        WalletTransactionType::Refund,
                        $locked,
                        'Pengembalian saldo toko pesanan '.$locked->order_number,
                    );
                }
            }

            return $locked->fresh(['items', 'payment']);
        });

        // Batalkan order lewat jalur cancel yang ada: stok dan kuota
        // kupon kembali di transaksi releaseOrder. Bila order sudah
        // cancelled (mis. webhook menyusul cancel manual), releaseOrder
        // mengembalikannya apa adanya tanpa efek ganda.
        $cancelled = $this->expirationService->releaseOrder($finalized->id, OrderStatus::Cancelled) ?? $finalized;

        // releaseOrder menandai payment Cancelled; status akhir payment
        // untuk order refund adalah Refunded.
        if ($cancelled->payment) {
            $cancelled->payment->update(['status' => PaymentStatus::Refunded]);
        }

        $result = $cancelled->fresh(['items', 'payment']);

        $this->audit->record(
            $actor,
            'order.refund_completed',
            Order::class,
            $result->id,
            ['refund_status' => RefundStatus::Processing->value],
            [
                'order_number' => $result->order_number,
                'refund_status' => RefundStatus::Completed->value,
                'refund_amount' => (int) $result->refund_amount,
                'refund_method' => $result->refund_method?->value,
                'refund_reference' => $result->refund_reference,
                'source' => $actor === null ? 'gateway_webhook' : 'admin',
            ],
        );
        $this->notifications->notifyBuyerRefund($result);

        return $result;
    }

    /**
     * Tentukan jalur refund dari payment_method order. Melempar
     * ApiException berkode bila data pembeli belum lengkap.
     */
    private function resolveRefundMethod(Order $order): RefundMethod
    {
        // Lunas penuh dengan saldo toko: tidak ada uang gateway/COD
        // yang bisa dikembalikan, seluruhnya kembali ke saldo.
        if ($order->payment_method === PaymentMethod::StoreCredit || $order->amountDue() === 0) {
            return RefundMethod::StoreCredit;
        }

        return match ($order->payment_method) {
            PaymentMethod::Qris => RefundMethod::Gateway,
            PaymentMethod::Va => $this->requireBankAccount($order, RefundMethod::Gateway),
            // COD dan transfer manual sama-sama tidak punya jalur
            // refund gateway: pembeli memilih transfer manual ke
            // rekening atau saldo toko.
            PaymentMethod::Cod, PaymentMethod::ManualTransfer => $this->resolveBuyerChoiceRefundMethod($order),
            PaymentMethod::StoreCredit => RefundMethod::StoreCredit,
        };
    }

    private function resolveBuyerChoiceRefundMethod(Order $order): RefundMethod
    {
        if (! in_array($order->refund_method, [RefundMethod::ManualTransfer, RefundMethod::StoreCredit], true)) {
            throw new ApiException(
                'Pembeli belum memilih jalur refund (transfer manual atau saldo toko).',
                'REFUND_CHOICE_REQUIRED',
                422,
            );
        }

        return $order->refund_method === RefundMethod::ManualTransfer
            ? $this->requireBankAccount($order, RefundMethod::ManualTransfer)
            : RefundMethod::StoreCredit;
    }

    private function requireBankAccount(Order $order, RefundMethod $method): RefundMethod
    {
        if (empty($order->refund_account_bank)
            || empty($order->refund_account_number)
            || empty($order->refund_account_name)) {
            throw new ApiException(
                'Pembeli belum mengisi rekening tujuan refund.',
                'REFUND_ACCOUNT_REQUIRED',
                422,
            );
        }

        return $method;
    }

    /**
     * @return array{bank: string, account_number: string, account_name: string}
     */
    private function bankAccountOf(Order $order): array
    {
        return [
            'bank' => (string) $order->refund_account_bank,
            'account_number' => (string) $order->refund_account_number,
            'account_name' => (string) $order->refund_account_name,
        ];
    }

    private function assertRefundableState(Order $order): void
    {
        if (in_array($order->status, [OrderStatus::Shipped, OrderStatus::Completed], true)) {
            throw new ApiException(
                'Pesanan yang sudah dikirim tidak dapat di-refund.',
                'REFUND_ALREADY_SHIPPED',
                422,
            );
        }

        if (! in_array($order->status, [OrderStatus::Paid, OrderStatus::Processing], true)) {
            throw new ApiException(
                'Hanya pesanan yang sudah lunas (paid/processing) yang dapat di-refund.',
                'REFUND_NOT_ELIGIBLE',
                422,
            );
        }

        // COD processing dianggap lunas (uang tunai diterima toko
        // sebelum pengiriman pada alur COD WarDrop); metode lain wajib
        // punya paid_at.
        if ($order->payment_method !== PaymentMethod::Cod && $order->paid_at === null) {
            throw new ApiException(
                'Pesanan belum tercatat lunas.',
                'REFUND_NOT_ELIGIBLE',
                422,
            );
        }
    }

    private function assertRefundNotSettled(Order $order): void
    {
        if ($order->refund_status === RefundStatus::Completed) {
            throw new ApiException(
                'Pesanan ini sudah di-refund.',
                'REFUND_ALREADY_COMPLETED',
                422,
            );
        }

        if ($order->refund_status === RefundStatus::Processing) {
            throw new ApiException(
                'Refund pesanan ini sedang diproses.',
                'REFUND_IN_PROGRESS',
                409,
            );
        }
    }
}
