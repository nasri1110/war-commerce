<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('war_events', function (Blueprint $table): void {
            $table->id();
            $table->string('title');
            $table->string('slug')->unique();
            $table->text('description')->nullable();
            $table->string('banner_url')->nullable();
            $table->timestamp('start_at')->index();
            $table->timestamp('end_at')->index();
            $table->boolean('allow_cod')->default(false);
            $table->unsignedSmallInteger('payment_timeout_minutes')->default(15);
            $table->string('status', 20)->default('draft')->index();
            $table->timestamps();
        });

        Schema::create('war_event_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('war_event_id')->constrained()->cascadeOnDelete();
            $table->foreignId('product_variant_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('war_price');
            $table->unsignedInteger('allocated_stock');
            $table->unsignedInteger('remaining_stock');
            $table->unsignedSmallInteger('max_qty_per_user')->default(1);
            $table->timestamps();

            $table->unique(['war_event_id', 'product_variant_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('war_event_items');
        Schema::dropIfExists('war_events');
    }
};
