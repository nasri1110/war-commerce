<?php

namespace App\Services;

use App\Enums\WalletTransactionType;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\User;
use App\Models\WalletTransaction;
use Illuminate\Support\Facades\DB;

/**
 * Saldo toko (store credit) pembeli.
 *
 * Semua mutasi mengunci baris user (lockForUpdate) dan menulis baris
 * wallet_transactions dengan balance_after dalam transaksi yang sama,
 * sehingga saldo tidak bisa minus dan tidak bisa terdebit dua kali
 * oleh checkout bersamaan. Metode di sini membuka DB::transaction
 * sendiri; bila dipanggil dari dalam transaksi pemanggil (checkout,
 * release order, refund) transaksi bersarang menjadi savepoint dan
 * lock tetap berlaku sampai transaksi terluar commit.
 */
class WalletService
{
    public function balance(User $user): int
    {
        return (int) User::query()->whereKey($user->id)->value('store_credit_balance');
    }

    /**
     * Kredit saldo (amount > 0).
     */
    public function credit(
        User $user,
        int $amount,
        WalletTransactionType $type,
        ?Order $order = null,
        ?string $description = null,
    ): WalletTransaction {
        if ($amount <= 0) {
            throw new ApiException('Nominal kredit saldo harus lebih dari 0.', 'INVALID_WALLET_AMOUNT', 422);
        }

        return DB::transaction(function () use ($user, $amount, $type, $order, $description): WalletTransaction {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();

            $newBalance = (int) $locked->store_credit_balance + $amount;
            $locked->forceFill(['store_credit_balance' => $newBalance])->save();

            return WalletTransaction::create([
                'user_id' => $locked->id,
                'amount' => $amount,
                'type' => $type,
                'order_id' => $order?->id,
                'balance_after' => $newBalance,
                'description' => $description,
            ]);
        });
    }

    /**
     * Debit saldo (amount > 0). Ditolak bila saldo tidak mencukupi;
     * saldo tidak pernah menjadi negatif.
     */
    public function debit(
        User $user,
        int $amount,
        WalletTransactionType $type,
        ?Order $order = null,
        ?string $description = null,
    ): WalletTransaction {
        if ($amount <= 0) {
            throw new ApiException('Nominal debit saldo harus lebih dari 0.', 'INVALID_WALLET_AMOUNT', 422);
        }

        return DB::transaction(function () use ($user, $amount, $type, $order, $description): WalletTransaction {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();

            if ((int) $locked->store_credit_balance < $amount) {
                throw new ApiException(
                    'Saldo toko tidak mencukupi.',
                    'INSUFFICIENT_STORE_CREDIT',
                    422,
                );
            }

            $newBalance = (int) $locked->store_credit_balance - $amount;
            $locked->forceFill(['store_credit_balance' => $newBalance])->save();

            return WalletTransaction::create([
                'user_id' => $locked->id,
                'amount' => -$amount,
                'type' => $type,
                'order_id' => $order?->id,
                'balance_after' => $newBalance,
                'description' => $description,
            ]);
        });
    }

    /**
     * Kembalikan saldo yang dipakai checkout untuk sebuah order saat
     * order batal/kedaluwarsa/ditolak. Idempoten: yang dikembalikan
     * adalah sisa debit bersih order itu (jumlah semua mutasi wallet
     * bertanda untuk order); panggilan kedua menemukan sisa 0.
     *
     * Refund yang sudah completed tidak diganggu di sini: RefundService
     * sudah mengkreditkan porsi saldo (atau seluruh total untuk refund
     * ke saldo) sehingga sisa bersihnya 0/positif.
     *
     * WAJIB dipanggil di dalam transaksi yang sama dengan release
     * stok/kupon, dengan baris order sudah terkunci oleh pemanggil
     * (pola yang sama seperti CouponService::releaseForOrder).
     */
    public function releaseForOrder(Order $order): void
    {
        if ((int) $order->store_credit_used <= 0) {
            return;
        }

        $net = (int) WalletTransaction::query()
            ->where('order_id', $order->id)
            ->sum('amount');

        if ($net >= 0) {
            return;
        }

        $user = User::query()->find($order->user_id);
        if ($user === null) {
            return;
        }

        $this->credit(
            $user,
            -$net,
            WalletTransactionType::Refund,
            $order,
            'Pengembalian saldo toko untuk pesanan '.$order->order_number,
        );
    }
}
