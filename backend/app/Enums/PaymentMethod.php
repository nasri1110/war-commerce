<?php

namespace App\Enums;

enum PaymentMethod: string
{
    case Qris = 'qris';
    case Va = 'va';
    case Cod = 'cod';

    /**
     * Transfer manual ke rekening toko: pembeli mengunggah bukti
     * transfer, admin mengonfirmasi lunas secara manual (tidak ada
     * charge gateway). Batas bayar memakai setting
     * manual_transfer_timeout_minutes (default 1440 menit).
     */
    case ManualTransfer = 'manual_transfer';

    /**
     * Order lunas penuh dengan saldo toko (use_store_credit menutup
     * seluruh total). Nilai ini TIDAK boleh dikirim pembeli sebagai
     * payment_method checkout — CheckoutController membatasi input ke
     * qris/va/cod; case ini hanya ditulis server saat saldo menutup
     * penuh total belanja.
     */
    case StoreCredit = 'store_credit';
}
