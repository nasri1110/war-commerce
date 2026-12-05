<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('war_events', function (Blueprint $table): void {
            // 'direct'   = checkout langsung charge pembayaran (perilaku lama).
            // 'approval' = checkout masuk antrean persetujuan admin; stok dan
            //              charge baru terjadi saat admin approve.
            $table->string('checkout_mode', 20)->default('direct')->after('allow_cod');
        });

        Schema::table('orders', function (Blueprint $table): void {
            // Alasan penolakan untuk order mode persetujuan admin yang ditolak.
            $table->text('rejection_reason')->nullable()->after('notes');
        });
    }

    public function down(): void
    {
        Schema::table('war_events', function (Blueprint $table): void {
            $table->dropColumn('checkout_mode');
        });

        Schema::table('orders', function (Blueprint $table): void {
            $table->dropColumn('rejection_reason');
        });
    }
};
