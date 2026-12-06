'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/format';
import { ProductImage } from './ProductImage';
import type { ProductImage as ProductImageData } from '@/types/api';

interface ProductCardCarouselProps {
  /** Galeri foto produk (terurut menurut sort_order dari API). */
  images?: ProductImageData[] | null;
  /** Foto utama (thumbnail_url) dipakai bila galeri kosong. */
  fallbackSrc?: string | null;
  alt: string;
  sizes: string;
  /** Kelas diteruskan ke tiap foto (mis. efek hover scale kartu). */
  className?: string;
  priority?: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Slider foto untuk kartu produk: satu foto berperilaku persis seperti
 * ProductImage biasa (tanpa kontrol); banyak foto menjadi carousel
 * scroll-snap yang bisa digeser sentuh di mobile, dengan panah
 * (muncul saat hover/fokus) dan titik indikator. Klik kontrol tidak
 * pernah menavigasi — aman dipakai di dalam Link kartu.
 */
export function ProductCardCarousel({ images, fallbackSrc, alt, sizes, className, priority }: ProductCardCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const slides = images && images.length > 0
    ? [...images].sort((a, b) => a.sort_order - b.sort_order).map((image) => image.url)
    : [fallbackSrc ?? null];

  // Data katalog di-refresh berkala; jaga indeks aktif tetap valid
  // bila jumlah foto berubah di antara render.
  useEffect(() => {
    setActiveIndex((current) => Math.min(current, slides.length - 1));
  }, [slides.length]);

  const scrollToSlide = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    setActiveIndex(index);
    track.scrollTo({
      left: index * track.clientWidth,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  if (slides.length <= 1) {
    return <ProductImage src={slides[0]} alt={alt} sizes={sizes} className={className} priority={priority} />;
  }

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    setActiveIndex(Math.max(0, Math.min(index, slides.length - 1)));
  };

  const goTo = (index: number) => (event: React.MouseEvent) => {
    // Kartu katalog membungkus area foto dengan Link: klik kontrol
    // carousel tidak boleh ikut menavigasi ke halaman detail.
    event.preventDefault();
    event.stopPropagation();
    scrollToSlide((index + slides.length) % slides.length);
  };

  const arrowClassName = cn(
    'absolute top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full',
    'border border-neutral-200 bg-white/95 text-neutral-900 shadow-soft transition-opacity',
    'opacity-0 hover:bg-white group-hover/carousel:opacity-100 group-focus-within/carousel:opacity-100 focus-visible:opacity-100',
  );

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={`Foto produk ${alt}`}
      className="group/carousel absolute inset-0"
    >
      <div
        ref={trackRef}
        onScroll={handleScroll}
        className="scrollbar-none flex h-full w-full snap-x snap-mandatory overflow-x-auto"
      >
        {slides.map((src, index) => (
          <div
            key={`${src}-${index}`}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} dari ${slides.length}`}
            className="relative h-full w-full shrink-0 snap-center"
          >
            <ProductImage
              src={src}
              alt={index === 0 ? alt : `${alt} (foto ${index + 1})`}
              sizes={sizes}
              className={className}
              priority={priority && index === 0}
            />
          </div>
        ))}
      </div>

      <button type="button" aria-label="Foto sebelumnya" onClick={goTo(activeIndex - 1)} className={cn(arrowClassName, 'left-2')}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" aria-label="Foto berikutnya" onClick={goTo(activeIndex + 1)} className={cn(arrowClassName, 'right-2')}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>

      <div className="absolute bottom-2 left-1/2 z-10 flex max-w-[85%] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5">
        {slides.map((src, index) => (
          <button
            key={`dot-${src}-${index}`}
            type="button"
            aria-label={`Lihat foto ${index + 1} dari ${slides.length}`}
            aria-current={index === activeIndex ? 'true' : undefined}
            onClick={goTo(index)}
            className="flex h-4 w-4 items-center justify-center rounded-full"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 rounded-full ring-1 ring-black/15 transition-colors',
                index === activeIndex ? 'bg-white' : 'bg-white/50',
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
