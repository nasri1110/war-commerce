<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Validasi API menerima URL sampai 500 karakter (images.*,
     * thumbnail_url, banner_url) dan product_images.url sudah
     * string(500), tetapi products.thumbnail_url dan
     * war_events.banner_url masih varchar(255) bawaan string().
     * Di PostgreSQL/MySQL strict, URL 256-500 karakter yang lolos
     * validasi akan meledak sebagai 500 saat INSERT/UPDATE.
     * Samakan lebar kolom dengan kontrak validasi.
     */
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            $table->string('thumbnail_url', 500)->nullable()->change();
        });

        Schema::table('war_events', function (Blueprint $table): void {
            $table->string('banner_url', 500)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            $table->string('thumbnail_url')->nullable()->change();
        });

        Schema::table('war_events', function (Blueprint $table): void {
            $table->string('banner_url')->nullable()->change();
        });
    }
};
