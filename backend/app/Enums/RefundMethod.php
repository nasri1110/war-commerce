<?php

namespace App\Enums;

/**
 * Jalur pengembalian dana refund.
 *
 * - Gateway:        refund lewat payment gateway ke sumber asal (QRIS)
 *                   atau ke rekening pembeli (VA).
 * - ManualTransfer: admin mentransfer manual ke rekening pembeli
 *                   (pilihan pembeli untuk order COD lunas).
 * - StoreCredit:    dana dikreditkan ke saldo toko pembeli
 *                   (pilihan pembeli untuk order COD lunas, atau order
 *                   yang lunas penuh dengan saldo toko).
 */
enum RefundMethod: string
{
    case Gateway = 'gateway';
    case ManualTransfer = 'manual_transfer';
    case StoreCredit = 'store_credit';
}
