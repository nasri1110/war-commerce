<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Penanda peringatan stok menipis per varian: terisi saat notifikasi
     * "stok menipis" sudah dikirim untuk penurunan stok yang sedang
     * berjalan, dan dikosongkan lagi (null) saat stok naik kembali di
     * atas ambang `low_stock_threshold` agar penurunan berikutnya
     * memicu notifikasi baru. Lihat App\Services\LowStockNotifier.
     */
    public function up(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->timestamp('low_stock_notified_at')->nullable()->after('stock_regular');
        });
    }

    public function down(): void
    {
        Schema::table('product_variants', function (Blueprint $table): void {
            $table->dropColumn('low_stock_notified_at');
        });
    }
};
