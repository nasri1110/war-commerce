'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { apiFetchBlob } from '@/lib/api';

/**
 * Gambar bukti transfer dari endpoint terautentikasi (disk privat).
 * File diambil sebagai blob dengan token login lalu ditampilkan via
 * object URL; klik membuka ukuran penuh di tab baru. Dipakai halaman
 * order pembeli (endpoint /orders/{orderNumber}/payment-proof) dan
 * panel admin (endpoint /admin/orders/{id}/payment-proof).
 */
export default function ProofImage({
  path,
  alt,
  width = 240,
  height = 240,
  className,
  fill = false,
  sizes,
  wrapperClassName,
  title,
}: {
  path: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  /** Mode fill: gambar mengisi kontainer relatif (dipakai panel admin). */
  fill?: boolean;
  sizes?: string;
  wrapperClassName?: string;
  title?: string;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;

    apiFetchBlob(path)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setObjectUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  if (failed) {
    return <p className="text-xs text-neutral-500">Bukti transfer tidak dapat dimuat.</p>;
  }

  if (!objectUrl) {
    return <p className="text-xs text-neutral-500">Memuat bukti transfer…</p>;
  }

  if (fill) {
    return (
      <a
        href={objectUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={title}
        className={wrapperClassName ?? 'relative block overflow-hidden'}
      >
        <Image src={objectUrl} alt={alt} fill sizes={sizes} unoptimized className={className} />
      </a>
    );
  }

  return (
    <a href={objectUrl} target="_blank" rel="noopener noreferrer" title={title} className="block w-fit">
      <Image
        src={objectUrl}
        alt={alt}
        width={width}
        height={height}
        unoptimized
        className={className ?? 'max-h-60 w-auto rounded border border-neutral-200 object-contain'}
      />
    </a>
  );
}
