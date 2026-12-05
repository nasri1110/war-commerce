'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { Eye, EyeOff, MessageSquareText, Trash2 } from 'lucide-react';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { formatDateTimeID } from '@/lib/format';
import { StarRating } from '@/components/StarRating';
import { Badge, Button, Card, CardHeader, ConfirmModal, EmptyState, Pagination, Select, Toast } from '@/components/ui';
import type { AdminReview } from '@/types/api';

/**
 * Panel moderasi ulasan untuk admin/owner: daftar ulasan dengan
 * filter status, sembunyikan/tampilkan, dan hapus (dengan modal
 * konfirmasi). Mandiri (state + Toast sendiri) agar halaman admin
 * hanya perlu memasangnya sebagai satu tab.
 */
export function AdminReviewsPanel() {
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewToDelete, setReviewToDelete] = useState<AdminReview | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<{ data: AdminReview[] }>(`/admin/reviews?${params.toString()}`);
      setReviews(res.data.data ?? []);
      setMeta(res.meta.pagination ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat ulasan.');
    } finally {
      setLoading(false);
    }
  }, [page, perPage, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleModerate = async (review: AdminReview) => {
    const nextStatus = review.status === 'visible' ? 'hidden' : 'visible';
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/reviews/${review.id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback(nextStatus === 'hidden' ? 'Ulasan disembunyikan dari publik.' : 'Ulasan ditampilkan kembali.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status ulasan.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!reviewToDelete) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/reviews/${reviewToDelete.id}`, { method: 'DELETE' });
      setFeedback('Ulasan dihapus permanen.');
      setReviewToDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus ulasan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        eyebrow="Moderasi"
        title="Ulasan Produk"
        description="Sembunyikan ulasan yang melanggar aturan atau hapus permanen. Ulasan tersembunyi tidak tampil ke pembeli dan tidak dihitung dalam rating produk."
        actions={
          <Select
            aria-label="Filter status ulasan"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-48 py-2 text-xs"
          >
            <option value="">Semua Status</option>
            <option value="visible">Tampil</option>
            <option value="hidden">Disembunyikan</option>
          </Select>
        }
      />
      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />
      <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
        {loading && reviews.length === 0 && (
          <p className="px-5 py-8 text-sm text-neutral-500 sm:px-6">Memuat ulasan...</p>
        )}
        {!loading && reviews.length === 0 && (
          <EmptyState
            icon={MessageSquareText}
            title="Tidak ada ulasan"
            description="Belum ada ulasan pada filter ini. Ulasan baru dari pembeli akan muncul di sini."
          />
        )}
        {reviews.map((review) => (
          <div key={review.id} className="flex gap-3.5 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
            {review.image_url ? (
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded border border-neutral-200">
                <Image src={review.image_url} alt="Foto ulasan" fill sizes="64px" className="object-cover" />
              </div>
            ) : (
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300"
              >
                {(review.user?.name ?? 'P').slice(0, 2)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-sm font-semibold text-neutral-950">{review.user?.name ?? 'Pembeli'}</span>
                <StarRating value={review.rating} size="sm" />
                {review.status === 'visible' ? (
                  <Badge tone="success">Tampil</Badge>
                ) : (
                  <Badge tone="warning">Disembunyikan</Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-neutral-500">
                {review.product?.name ?? 'Produk'} • {review.user?.email ?? '-'} • {formatDateTimeID(review.created_at)}
              </p>
              {review.body && (
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-neutral-700">{review.body}</p>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row sm:items-start">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => handleModerate(review)}>
                {review.status === 'visible' ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" strokeWidth={2} /> Sembunyikan
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" strokeWidth={2} /> Tampilkan
                  </>
                )}
              </Button>
              <Button size="sm" variant="dangerSoft" disabled={busy} onClick={() => setReviewToDelete(review)}>
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Hapus
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Pagination
        meta={meta}
        onPageChange={setPage}
        onPerPageChange={(n) => {
          setPerPage(n);
          setPage(1);
        }}
        itemLabel="ulasan"
        disabled={busy || loading}
      />
      <ConfirmModal
        open={reviewToDelete !== null}
        title="Hapus ulasan ini?"
        description={`Ulasan dari ${reviewToDelete?.user?.name ?? 'pembeli'} untuk ${reviewToDelete?.product?.name ?? 'produk'} akan dihapus permanen beserta fotonya. Tindakan ini tidak bisa dibatalkan; gunakan Sembunyikan bila hanya ingin menariknya dari publik.`}
        confirmLabel="Hapus Ulasan"
        busy={busy}
        onConfirm={confirmDelete}
        onClose={() => setReviewToDelete(null)}
      />
    </Card>
  );
}
