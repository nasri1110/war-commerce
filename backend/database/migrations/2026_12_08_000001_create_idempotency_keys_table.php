<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('idempotency_keys', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('scope', 64);
            // Kunci mentah dari klien tidak disimpan; hash cukup untuk
            // mencocokkan retry tanpa menjadikan tabel ini daftar kunci.
            $table->char('key_hash', 64);
            $table->char('request_hash', 64);
            $table->uuid('claim_token');
            $table->string('status', 24)->default('processing');
            $table->foreignId('order_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('expires_at');
            $table->timestamps();

            $table->unique(['user_id', 'scope', 'key_hash'], 'idempotency_keys_user_scope_key_unique');
            $table->index(['status', 'expires_at']);
            $table->index('order_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('idempotency_keys');
    }
};
