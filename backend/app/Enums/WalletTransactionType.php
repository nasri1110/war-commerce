<?php

namespace App\Enums;

/**
 * Jenis mutasi saldo toko (wallet_transactions.type).
 * Nominal disimpan bertanda: kredit positif, debit negatif.
 *
 * - Credit:   penambahan saldo generik (mis. kompensasi admin).
 * - Debit:    pengurangan saldo generik.
 * - Refund:   pengembalian dana ke saldo (refund order ke saldo toko,
 *             atau pengembalian saldo yang dipakai checkout saat order
 *             batal/kedaluwarsa/ditolak).
 * - Checkout: pemakaian saldo untuk membayar (sebagian/penuh) checkout.
 */
enum WalletTransactionType: string
{
    case Credit = 'credit';
    case Debit = 'debit';
    case Refund = 'refund';
    case Checkout = 'checkout';
}
