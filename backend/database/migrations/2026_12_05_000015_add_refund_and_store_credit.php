<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            // Saldo toko pembeli (Rupiah, integer). Hanya diubah lewat
            // WalletService dengan lockForUpdate; tidak pernah negatif.
            $table->unsignedBigInteger('store_credit_balance')->default(0);
        });

        Schema::table('orders', function (Blueprint $table): void {
            // Saldo toko yang dipakai membayar order ini (0 = tidak pakai).
            // Sisa yang ditagih gateway/COD = total_amount - store_credit_used.
            $table->unsignedBigInteger('store_credit_used')->default(0);

            $table->string('refund_status', 20)->default('none')->index();
            $table->unsignedBigInteger('refund_amount')->nullable();
            $table->string('refund_method', 30)->nullable();
            $table->string('refund_reference', 120)->nullable();
            $table->timestamp('refunded_at')->nullable();
            $table->string('refund_account_bank', 50)->nullable();
            $table->string('refund_account_number', 30)->nullable();
            $table->string('refund_account_name', 100)->nullable();
            $table->text('refund_failure_reason')->nullable();
        });

        Schema::create('wallet_transactions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Bertanda: kredit positif, debit negatif (Rupiah).
            $table->bigInteger('amount');
            $table->string('type', 20)->index();
            $table->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedBigInteger('balance_after');
            $table->string('description')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'created_at']);
            $table->index(['order_id', 'type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wallet_transactions');

        Schema::table('orders', function (Blueprint $table): void {
            $table->dropColumn([
                'store_credit_used',
                'refund_status',
                'refund_amount',
                'refund_method',
                'refund_reference',
                'refunded_at',
                'refund_account_bank',
                'refund_account_number',
                'refund_account_name',
                'refund_failure_reason',
            ]);
        });

        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn('store_credit_balance');
        });
    }
};
