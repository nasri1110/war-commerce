<?php

namespace App\Enums;

/**
 * Status refund pada order.
 *
 * - None:       belum ada refund (default).
 * - Pending:    pembeli sudah mengisi data refund (rekening / pilihan COD),
 *               menunggu admin memproses.
 * - Processing: admin sedang memproses (klaim terkunci, panggilan gateway
 *               berjalan di luar transaksi DB).
 * - Completed:  dana sudah dikembalikan; order dibatalkan.
 * - Failed:     gateway menolak/gagal; pesan tersimpan di
 *               orders.refund_failure_reason dan admin boleh retry.
 */
enum RefundStatus: string
{
    case None = 'none';
    case Pending = 'pending';
    case Processing = 'processing';
    case Completed = 'completed';
    case Failed = 'failed';
}
