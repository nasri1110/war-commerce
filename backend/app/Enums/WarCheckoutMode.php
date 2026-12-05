<?php

namespace App\Enums;

enum WarCheckoutMode: string
{
    /** Checkout langsung me-reserve stok dan charge pembayaran (perilaku lama). */
    case Direct = 'direct';

    /** Checkout masuk antrean persetujuan admin; stok di-reserve dan charge dibuat saat admin approve. */
    case Approval = 'approval';
}
