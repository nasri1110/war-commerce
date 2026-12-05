'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { MessageSquareText } from 'lucide-react';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { formatDateTimeID } from '@/lib/format';
import { StarRating } from '@/components/StarRating';
import { Pagination } from '@/components/ui';
import type { PublicReview, ReviewSummary } from '@/types/api';

interface ReviewListProps {
  slug: string;
  /** Ringkasan dari detail produk; diperbarui dari meta daftar ulasan bila tersedia. */
  summary?: ReviewSummary;
}

function formatAverage(average: number | null): string {
  if (average === null) return '-';
  return average.toFixed(1).replace('.', ',');
}

/**
 * Daftar ulasan publik satu produk: ringkasan bintang + distribusi,
 * lalu ulasan terbaru dengan foto dan pagination. Teks ulasan
 * dirender sebagai teks biasa (React escape) — tidak pernah HTML.
 */
export function ReviewList({ slug, summary: initialSummary }: ReviewListProps) {
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [summary, setSummary] = useState<ReviewSummary | undefined>(initialSummary);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ data: PublicReview[] }>(`/products/${slug}/reviews?page=${page}&per_page=10`);
      setReviews(res.data.data ?? []);
      setMeta(res.meta.pagination ?? null);
      const metaSummary = (res.meta as { review_summary?: ReviewSummary }).review_summary;
      if (metaSummary) setSummary(metaSummary);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat ulasan.');
    } finally {
      setLoading(false);
    }
  }, [slug, page]);

  useEffect(() => {
    load();
  }, [load]);

  const total = summary?.count ?? 0;

  return (
    <section aria-label="Ulasan pembeli" className="rounded-md border border-neutral-200 bg-white p-6 md:p-8">
      <h2 className="font-display text-xl font-semibold tracking-tight text-neutral-950">Ulasan Pembeli</h2>

      {summary && total > 0 ? (
        <div className="mt-5 flex flex-wrap items-start gap-8 border-b border-neutral-100 pb-6">
          <div className="text-center">
            <div className="font-display text-4xl font-bold tabular-nums text-neutral-950">
              {formatAverage(summary.average)}
            </div>
            <StarRating value={summary.average ?? 0} size="sm" className="mt-1.5" />
            <p className="mt-1 text-xs text-neutral-500">{total} ulasan</p>
          </div>
          <div className="min-w-52 flex-1 space-y-1.5">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = summary.distribution[String(star)] ?? 0;
              const pct = total > 0 ? Math.round((count / total) * 100) : 0;
              return (
                <div key={star} className="flex items-center gap-2 text-xs text-neutral-600">
                  <span className="w-6 shrink-0 tabular-nums">{star} ★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                    <span className="block h-full rounded-full bg-brass-400" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="w-8 shrink-0 text-right tabular-nums">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {error && (
        <div className="mt-5 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {loading && reviews.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-500">Memuat ulasan...</p>
      ) : reviews.length === 0 ? (
        <div className="mt-6 flex flex-col items-center px-6 py-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 ring-1 ring-neutral-200">
            <MessageSquareText className="h-5 w-5 text-neutral-400" strokeWidth={1.75} />
          </span>
          <p className="mt-3 text-sm font-medium text-neutral-900">Belum ada ulasan</p>
          <p className="mt-1 max-w-sm text-sm text-neutral-500">
            Jadilah pembeli pertama yang membagikan pengalaman memakai produk ini.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-100">
          {reviews.map((review) => (
            <article key={review.id} className="flex gap-3.5 py-5">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300"
              >
                {review.buyer_name.slice(0, 2)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-sm font-semibold text-neutral-950">{review.buyer_name}</span>
                  <StarRating value={review.rating} size="sm" />
                  <span className="text-xs text-neutral-400">{formatDateTimeID(review.created_at)}</span>
                </div>
                {review.body && (
                  <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-neutral-700">{review.body}</p>
                )}
                {review.image_url && (
                  <div className="relative mt-3 h-24 w-24 overflow-hidden rounded border border-neutral-200">
                    <Image
                      src={review.image_url}
                      alt={`Foto ulasan dari ${review.buyer_name}`}
                      fill
                      sizes="96px"
                      className="object-cover"
                    />
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Pagination meta={meta} onPageChange={setPage} itemLabel="ulasan" disabled={loading} className="px-0" />
    </section>
  );
}
