<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->string('phone', 25)->nullable()->unique()->after('email');
            $table->string('role', 20)->default('user')->index()->after('password');
            $table->timestamp('phone_verified_at')->nullable()->after('email_verified_at');
            $table->boolean('is_cod_blocked')->default(false)->after('phone_verified_at');
            $table->string('cod_blocked_reason')->nullable()->after('is_cod_blocked');
            $table->boolean('is_active')->default(true)->index()->after('cod_blocked_reason');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn([
                'phone',
                'role',
                'phone_verified_at',
                'is_cod_blocked',
                'cod_blocked_reason',
                'is_active',
            ]);
        });
    }
};
