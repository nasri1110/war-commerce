import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductImage } from './ProductImage';

describe('ProductImage', () => {
  it('menampilkan gambar produk bila src tersedia', () => {
    render(<ProductImage src="https://example.com/produk.jpg" alt="Kaos Oversize" sizes="100vw" />);

    const img = screen.getByAltText('Kaos Oversize');
    expect(img).toBeInTheDocument();
    expect(img.getAttribute('src')).toContain(encodeURIComponent('https://example.com/produk.jpg'));
  });

  it('menampilkan placeholder bila gambar gagal dimuat', () => {
    render(<ProductImage src="https://example.com/rusak.jpg" alt="Kaos Oversize" sizes="100vw" />);

    fireEvent.error(screen.getByAltText('Kaos Oversize'));

    const placeholder = screen.getByRole('img', { name: 'Kaos Oversize' });
    expect(placeholder.tagName).toBe('DIV');
    expect(screen.queryByAltText('Kaos Oversize')).not.toBeInTheDocument();
  });

  it('menampilkan placeholder bila src kosong', () => {
    render(<ProductImage src={null} alt="Produk Tanpa Gambar" sizes="100vw" />);

    expect(screen.getByRole('img', { name: 'Produk Tanpa Gambar' })).toBeInTheDocument();
    expect(screen.queryByAltText('Produk Tanpa Gambar')).not.toBeInTheDocument();
  });
});
