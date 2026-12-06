import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProductCardCarousel } from './ProductCardCarousel';
import type { ProductImage } from '@/types/api';

const SLIDE_WIDTH = 300;

function makeImages(count: number): ProductImage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    url: `https://example.com/foto-${i + 1}.jpg`,
    sort_order: i,
  }));
}

/** jsdom tidak punya layout: tetapkan lebar slide & stub scrollTo. */
function prepareTrack(container: HTMLElement) {
  const track = container.querySelector('.snap-x') as HTMLDivElement;
  Object.defineProperty(track, 'clientWidth', { configurable: true, value: SLIDE_WIDTH });
  track.scrollTo = vi.fn();
  return track;
}

function activeDot() {
  return screen.getByRole('button', { current: true });
}

describe('ProductCardCarousel', () => {
  it('satu foto: tampil seperti gambar biasa tanpa kontrol', () => {
    render(
      <ProductCardCarousel images={makeImages(1)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );

    expect(screen.getByAltText('Kaos Oversize')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /Foto produk/ })).not.toBeInTheDocument();
  });

  it('tanpa galeri: memakai thumbnail sebagai satu-satunya foto', () => {
    render(
      <ProductCardCarousel images={[]} fallbackSrc="https://example.com/thumb.jpg" alt="Hoodie" sizes="100vw" />,
    );

    expect(screen.getByAltText('Hoodie').getAttribute('src')).toContain(encodeURIComponent('https://example.com/thumb.jpg'));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('tanpa foto sama sekali: placeholder tanpa kontrol', () => {
    render(<ProductCardCarousel images={null} fallbackSrc={null} alt="Produk Kosong" sizes="100vw" />);

    expect(screen.getByRole('img', { name: 'Produk Kosong' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('banyak foto: panah dan titik indikator tampil, foto pertama aktif', () => {
    const { container } = render(
      <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );
    prepareTrack(container);

    expect(screen.getByRole('button', { name: 'Foto sebelumnya' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Foto berikutnya' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Lihat foto \d dari 3/ })).toHaveLength(3);
    expect(activeDot()).toHaveAccessibleName('Lihat foto 1 dari 3');
    expect(screen.getByAltText('Kaos Oversize')).toBeInTheDocument();
    expect(screen.getByAltText('Kaos Oversize (foto 2)')).toBeInTheDocument();
  });

  it('mengurutkan foto menurut sort_order', () => {
    const images = [
      { id: 3, url: 'https://example.com/ketiga.jpg', sort_order: 2 },
      { id: 1, url: 'https://example.com/pertama.jpg', sort_order: 0 },
      { id: 2, url: 'https://example.com/kedua.jpg', sort_order: 1 },
    ];
    render(<ProductCardCarousel images={images} fallbackSrc={null} alt="Produk Urut" sizes="100vw" />);

    expect(screen.getByAltText('Produk Urut').getAttribute('src')).toContain(encodeURIComponent('https://example.com/pertama.jpg'));
    expect(screen.getByAltText('Produk Urut (foto 3)').getAttribute('src')).toContain(encodeURIComponent('https://example.com/ketiga.jpg'));
  });

  it('klik panah berikutnya menggeser ke foto selanjutnya dan memindahkan titik aktif', () => {
    const { container } = render(
      <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );
    const track = prepareTrack(container);

    fireEvent.click(screen.getByRole('button', { name: 'Foto berikutnya' }));

    expect(track.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: SLIDE_WIDTH }));
    expect(activeDot()).toHaveAccessibleName('Lihat foto 2 dari 3');
  });

  it('panah berputar dari foto terakhir ke pertama dan sebaliknya', () => {
    const { container } = render(
      <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );
    const track = prepareTrack(container);

    fireEvent.click(screen.getByRole('button', { name: 'Foto sebelumnya' }));
    expect(track.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 2 * SLIDE_WIDTH }));
    expect(activeDot()).toHaveAccessibleName('Lihat foto 3 dari 3');

    fireEvent.click(screen.getByRole('button', { name: 'Foto berikutnya' }));
    expect(track.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 0 }));
    expect(activeDot()).toHaveAccessibleName('Lihat foto 1 dari 3');
  });

  it('klik titik indikator melompat ke foto yang dipilih', () => {
    const { container } = render(
      <ProductCardCarousel images={makeImages(4)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );
    const track = prepareTrack(container);

    fireEvent.click(screen.getByRole('button', { name: 'Lihat foto 4 dari 4' }));

    expect(track.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 3 * SLIDE_WIDTH }));
    expect(activeDot()).toHaveAccessibleName('Lihat foto 4 dari 4');
  });

  it('geser sentuh (scroll) memperbarui titik aktif', () => {
    const { container } = render(
      <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );
    const track = prepareTrack(container);

    track.scrollLeft = 2 * SLIDE_WIDTH;
    fireEvent.scroll(track);

    expect(activeDot()).toHaveAccessibleName('Lihat foto 3 dari 3');
  });

  it('klik kontrol tidak menavigasi link kartu', () => {
    const onCardClick = vi.fn();
    const { container } = render(
      <a href="/products/kaos-oversize" onClick={onCardClick}>
        <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />
      </a>,
    );
    prepareTrack(container);

    fireEvent.click(screen.getByRole('button', { name: 'Foto berikutnya' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lihat foto 3 dari 3' }));

    expect(onCardClick).not.toHaveBeenCalled();
  });

  it('foto yang gagal dimuat menjadi placeholder, foto lain tetap tampil', () => {
    render(
      <ProductCardCarousel images={makeImages(3)} fallbackSrc={null} alt="Kaos Oversize" sizes="100vw" />,
    );

    fireEvent.error(screen.getByAltText('Kaos Oversize (foto 2)'));

    const placeholder = screen.getByRole('img', { name: 'Kaos Oversize (foto 2)' });
    expect(placeholder.tagName).toBe('DIV');
    expect(screen.queryByAltText('Kaos Oversize (foto 2)')).not.toBeInTheDocument();
    expect(screen.getByAltText('Kaos Oversize')).toBeInTheDocument();
    expect(screen.getByAltText('Kaos Oversize (foto 3)')).toBeInTheDocument();
  });
});
