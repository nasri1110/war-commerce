'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { ImagePlus, Pencil, Trash2, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { validateImageFile } from '@/lib/productForm';
import { StarRating } from '@/components/StarRating';
import { Button, Field, Textarea } from '@/components/ui';
import type { Review } from '@/types/api';

interface ReviewFormProps {
  orderItemId: number;
  productName: string;
  /** Ulasan yang sudah ada untuk item ini (mode tampil + ubah/hapus). */
  existingReview?: Review | null;
  /** Dipanggil setelah ulasan dibuat/diubah/dihapus agar halaman induk memuat ulang. */
  onChanged?: () => void;
}

const MAX_BODY = 1000;

/**
 * Form ulasan untuk satu item pesanan: pilih bintang, teks, foto
 * opsional (diunggah lewat /reviews/upload-image). Bila item sudah
 * diulas, menampilkan ulasan sendiri dengan aksi ubah/hapus.
 */
export function ReviewForm({ orderItemId, productName, existingReview, onChanged }: ReviewFormProps) {
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(existingReview?.rating ?? 0);
  const [body, setBody] = useState(existingReview?.body ?? '');
  const [imageUrl, setImageUrl] = useState<string | null>(existingReview?.image_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showForm = !existingReview || editing;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const fileError = validateImageFile(file);
    if (fileError) {
      setError(fileError);
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await apiFetch<{ url: string }>('/reviews/upload-image', {
        method: 'POST',
        body: formData,
      });
      setImageUrl(res.data.url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (rating < 1) {
      setError('Pilih rating bintang terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const payload = {
        rating,
        body: body.trim() === '' ? null : body.trim(),
        image_url: imageUrl,
      };
      if (existingReview) {
        await apiFetch(`/reviews/${existingReview.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Ulasan Anda diperbarui.');
        setEditing(false);
      } else {
        await apiFetch('/reviews', {
          method: 'POST',
          body: JSON.stringify({ order_item_id: orderItemId, ...payload }),
        });
        setFeedback('Terima kasih! Ulasan Anda sudah terkirim.');
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim ulasan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!existingReview) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/reviews/${existingReview.id}`, { method: 'DELETE' });
      setConfirmingDelete(false);
      setFeedback('Ulasan Anda dihapus.');
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus ulasan.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!showForm && existingReview) {
    return (
      <div className="rounded-lg border border-neutral-200 bg-stone-50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-900">
            Ulasan Anda <StarRating value={existingReview.rating} size="sm" />
            {existingReview.status === 'hidden' && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                Disembunyikan admin
              </span>
            )}
          </span>
          <span className="flex gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={submitting}
              onClick={() => {
                setRating(existingReview.rating);
                setBody(existingReview.body ?? '');
                setImageUrl(existingReview.image_url ?? null);
                setEditing(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Ubah
            </Button>
            {confirmingDelete ? (
              <>
                <Button size="sm" variant="danger" disabled={submitting} onClick={handleDelete}>
                  {submitting ? 'Menghapus...' : 'Ya, Hapus'}
                </Button>
                <Button size="sm" variant="ghost" disabled={submitting} onClick={() => setConfirmingDelete(false)}>
                  Batal
                </Button>
              </>
            ) : (
              <Button size="sm" variant="dangerSoft" disabled={submitting} onClick={() => setConfirmingDelete(true)}>
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Hapus
              </Button>
            )}
          </span>
        </div>
        {existingReview.body && (
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-neutral-700">{existingReview.body}</p>
        )}
        {existingReview.image_url && (
          <div className="relative mt-2.5 h-20 w-20 overflow-hidden rounded border border-neutral-200">
            <Image src={existingReview.image_url} alt="Foto ulasan Anda" fill sizes="80px" className="object-cover" />
          </div>
        )}
        {feedback && <p className="mt-2 text-xs font-medium text-emerald-700">{feedback}</p>}
        {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-neutral-200 bg-stone-50 p-3.5">
      <p className="text-xs font-semibold text-neutral-900">
        {existingReview ? `Ubah ulasan untuk ${productName}` : `Beri ulasan untuk ${productName}`}
      </p>
      <div className="mt-2.5">
        <StarRating value={rating} onChange={setRating} size="lg" disabled={submitting} />
      </div>
      <Field label="Cerita pengalaman Anda (opsional)" className="mt-3" htmlFor="review-body">
        <Textarea
          id="review-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          maxLength={MAX_BODY}
          placeholder="Bagaimana kualitas, ukuran, dan kenyamanannya?"
          disabled={submitting}
        />
      </Field>
      <p className="mt-1 text-right text-[11px] tabular-nums text-neutral-400">
        {body.length}/{MAX_BODY}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label="Unggah foto ulasan"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={uploading || submitting}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus className="h-3.5 w-3.5" strokeWidth={2} /> {uploading ? 'Mengunggah...' : 'Tambah Foto'}
        </Button>
        {imageUrl && (
          <span className="relative h-12 w-12 overflow-hidden rounded border border-neutral-200">
            <Image src={imageUrl} alt="Pratinjau foto ulasan" fill sizes="48px" className="object-cover" />
            <button
              type="button"
              aria-label="Hapus foto ulasan"
              onClick={() => setImageUrl(null)}
              className="absolute right-0.5 top-0.5 rounded-full bg-neutral-950/70 p-0.5 text-white hover:bg-neutral-950"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>

      {error && <p className="mt-2.5 text-xs font-medium text-red-700">{error}</p>}
      {feedback && <p className="mt-2.5 text-xs font-medium text-emerald-700">{feedback}</p>}

      <div className="mt-3.5 flex flex-wrap gap-2">
        <Button size="sm" disabled={submitting || uploading} onClick={handleSubmit}>
          {submitting ? 'Mengirim...' : existingReview ? 'Simpan Perubahan' : 'Kirim Ulasan'}
        </Button>
        {existingReview && (
          <Button size="sm" variant="ghost" disabled={submitting} onClick={() => setEditing(false)}>
            Batal
          </Button>
        )}
      </div>
    </div>
  );
}
