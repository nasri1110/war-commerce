<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_images', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained()->cascadeOnDelete();
            $table->string('url', 500);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->index(['product_id', 'sort_order']);
        });

        // Backfill: existing products keep their single thumbnail as
        // the first (main) gallery image.
        DB::table('products')
            ->whereNotNull('thumbnail_url')
            ->where('thumbnail_url', '!=', '')
            ->orderBy('id')
            ->each(function (object $product): void {
                DB::table('product_images')->insert([
                    'product_id' => $product->id,
                    'url' => $product->thumbnail_url,
                    'sort_order' => 0,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_images');
    }
};
