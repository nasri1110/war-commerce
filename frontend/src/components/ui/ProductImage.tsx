'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/format';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  /** Kelas untuk ikon placeholder saat gambar gagal dimuat. */
  iconClassName?: string;
}

/**
 * Gambar produk (mode fill, untuk kontainer relatif) dengan fallback anggun:
 * bila URL gambar gagal dimuat (404, jaringan, URL eksternal mati),
 * tampilkan placeholder netral berisi ikon — bukan teks alt mentah
 * yang merusak layout kartu.
 */
export function ProductImage({ src, alt, sizes, className, priority, iconClassName }: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="absolute inset-0 flex items-center justify-center bg-stone-100 text-neutral-400"
      >
        <ImageOff className={cn('h-8 w-8', iconClassName)} strokeWidth={1.5} aria-hidden="true" />
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      className={cn('object-cover', className)}
      onError={() => setFailed(true)}
    />
  );
}
