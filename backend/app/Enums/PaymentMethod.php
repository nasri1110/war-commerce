<?php

namespace App\Enums;

enum PaymentMethod: string
{
    case Qris = 'qris';
    case Va = 'va';
    case Cod = 'cod';

    /**
     * Order lunas penuh dengan saldo toko (use_store_credit menutup
     * seluruh total). Nilai ini TIDAK boleh dikirim pembeli sebagai
     * payment_method checkout — CheckoutController membatasi input ke
     * qris/va/cod; case ini hanya ditulis server saat saldo menutup
     * penuh total belanja.
     */
    case StoreCredit = 'store_credit';
}
