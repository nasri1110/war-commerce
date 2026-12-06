<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Kolom pendukung pola access token + refresh token (enterprise):
     *
     * - family_id: mengelompokkan pasangan access+refresh token dari satu
     *   sesi login ("token family"). Logout mencabut seluruh family,
     *   rotasi refresh menerbitkan pasangan baru dalam family yang sama.
     * - rotated_at: penanda refresh token yang sudah dirotasi. Barisnya
     *   sengaja TIDAK dihapus agar pemakaian ulang refresh token lama
     *   (indikasi pencurian token) bisa dideteksi dan seluruh token
     *   pengguna dicabut. Token yang dirotasi juga diberi expires_at
     *   lampau sehingga guard Sanctum menolaknya untuk API biasa.
     */
    public function up(): void
    {
        Schema::table('personal_access_tokens', function (Blueprint $table) {
            $table->string('family_id', 64)->nullable()->index()->after('name');
            $table->timestamp('rotated_at')->nullable()->after('expires_at');
        });
    }

    public function down(): void
    {
        Schema::table('personal_access_tokens', function (Blueprint $table) {
            $table->dropColumn(['family_id', 'rotated_at']);
        });
    }
};
