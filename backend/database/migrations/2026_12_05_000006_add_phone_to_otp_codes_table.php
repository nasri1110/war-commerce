<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('otp_codes', function (Blueprint $table): void {
            // OTP verifikasi nomor HP dikunci ke nomor tujuan, bukan email.
            // Kolom email lama tetap terisi (email pemilik) karena NOT NULL
            // dan dipakai jalur OTP email yang sudah ada.
            $table->string('phone', 25)->nullable()->after('email');
            $table->index(['phone', 'type']);
        });
    }

    public function down(): void
    {
        Schema::table('otp_codes', function (Blueprint $table): void {
            $table->dropIndex(['phone', 'type']);
            $table->dropColumn('phone');
        });
    }
};
