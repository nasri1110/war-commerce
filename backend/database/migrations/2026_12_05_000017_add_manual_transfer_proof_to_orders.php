<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Bukti transfer untuk metode pembayaran manual_transfer:
     * pembeli mengunggah gambar bukti (manual_proof_path di disk
     * public folder payment-proofs/), admin mengonfirmasi atau
     * menolaknya. manual_proof_status: none|pending|rejected|verified.
     */
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table): void {
            $table->string('manual_proof_path')->nullable()->after('rejection_reason');
            $table->string('manual_proof_status')->default('none')->after('manual_proof_path');
            $table->timestamp('manual_proof_uploaded_at')->nullable()->after('manual_proof_status');
            $table->string('manual_proof_rejection_reason')->nullable()->after('manual_proof_uploaded_at');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table): void {
            $table->dropColumn([
                'manual_proof_path',
                'manual_proof_status',
                'manual_proof_uploaded_at',
                'manual_proof_rejection_reason',
            ]);
        });
    }
};
