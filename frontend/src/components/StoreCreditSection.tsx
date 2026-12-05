'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Wallet } from 'lucide-react';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { normalizeWalletResponse } from '@/lib/refund';
import { Pagination } from '@/components/ui';
import type { WalletTransaction } from '@/types/api';

/**
 * Seksi Saldo Toko di halaman profil: saldo saat ini + riwayat transaksi
 * (kredit/debit) terpaginasi dari GET /wallet.
 */
export function StoreCreditSection() {
  const [balance, setBalance] = useState<number | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<unknown>(`/wallet?page=${page}&per_page=${perPage}`);
      const normalized = normalizeWalletResponse(res.data, res.meta.pagination ?? null);
      setBalance(normalized.wallet.balance);
      setTransactions(normalized.wallet.transactions);
      setMeta(normalized.pagination);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat saldo toko.');
    } finally {
      setLoading(false);
    }
  }, [page, perPage]);

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  return (
    <section className="rounded-md border border-neutral-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
          <Wallet className="h-4 w-4" strokeWidth={2} /> Saldo Toko
        </h2>
        <div className="text-right">
          <p className="text-[11px] font-medium text-neutral-500">Saldo Saat Ini</p>
          <p className="font-display text-xl font-semibold tabular-nums text-neutral-950">
            {balance === null ? '—' : formatRupiah(balance)}
          </p>
        </div>
      </div>

      <p className="px-5 pb-4 text-xs text-neutral-500">
        Saldo toko berasal dari pengembalian dana (refund) dan dapat dipakai untuk memotong tagihan saat checkout.
      </p>

      {error ? (
        <div className="px-5 pb-5">
          <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
          <button
            type="button"
            onClick={loadWallet}
            className="mt-3 rounded bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            Coba Lagi
          </button>
        </div>
      ) : loading && transactions.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-neutral-500">Memuat riwayat saldo...</p>
      ) : transactions.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-neutral-500">
          Belum ada transaksi saldo. Saldo akan muncul di sini setelah ada refund yang dikembalikan sebagai saldo toko.
        </p>
      ) : (
        <div className="divide-y divide-neutral-100 border-t border-neutral-100">
          {transactions.map((tx) => (
            <div key={tx.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    tx.type === 'credit' ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-neutral-600'
                  }`}
                >
                  {tx.type === 'credit' ? (
                    <ArrowDownLeft className="h-4 w-4" strokeWidth={2} />
                  ) : (
                    <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-900">{tx.description}</p>
                  <p className="text-xs text-neutral-500">
                    {tx.type === 'credit' ? 'Saldo masuk' : 'Saldo terpakai'}
                    {tx.order_number ? (
                      <>
                        {' '}• <span className="font-mono">{tx.order_number}</span>
                      </>
                    ) : null}{' '}
                    • {formatDateTimeID(tx.created_at)}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 text-sm font-semibold tabular-nums ${
                  tx.type === 'credit' ? 'text-emerald-700' : 'text-neutral-950'
                }`}
              >
                {tx.type === 'credit' ? '+' : '-'}
                {formatRupiah(tx.amount)}
              </span>
            </div>
          ))}
        </div>
      )}

      <Pagination
        meta={meta}
        onPageChange={setPage}
        onPerPageChange={(n) => {
          setPerPage(n);
          setPage(1);
        }}
        itemLabel="transaksi"
        disabled={loading}
      />
    </section>
  );
}
