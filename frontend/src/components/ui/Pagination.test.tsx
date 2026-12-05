import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PaginationMeta } from '@/lib/api';
import { buildPageItems, Pagination } from './Pagination';

const meta = (overrides: Partial<PaginationMeta> = {}): PaginationMeta => ({
  current_page: 1,
  last_page: 4,
  per_page: 15,
  total: 52,
  from: 1,
  to: 15,
  ...overrides,
});

describe('buildPageItems', () => {
  it('menampilkan semua halaman bila total halaman sedikit', () => {
    expect(buildPageItems(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('memakai ellipsis di kedua sisi untuk halaman tengah', () => {
    expect(buildPageItems(10, 20)).toEqual([1, 'ellipsis', 9, 10, 11, 'ellipsis', 20]);
  });

  it('memakai satu ellipsis untuk halaman awal dan akhir', () => {
    expect(buildPageItems(1, 20)).toEqual([1, 2, 'ellipsis', 20]);
    expect(buildPageItems(20, 20)).toEqual([1, 'ellipsis', 19, 20]);
  });
});

describe('Pagination', () => {
  it('menampilkan info rentang dan total item', () => {
    render(<Pagination meta={meta()} onPageChange={vi.fn()} itemLabel="produk" />);
    expect(screen.getByText(/dari/)).toBeInTheDocument();
    expect(screen.getByText('52')).toBeInTheDocument();
    expect(screen.getByText(/produk/)).toBeInTheDocument();
  });

  it('memanggil onPageChange saat nomor halaman dan tombol berikutnya diklik', () => {
    const onPageChange = vi.fn();
    render(<Pagination meta={meta()} onPageChange={onPageChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Halaman 3' }));
    expect(onPageChange).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByRole('button', { name: 'Halaman berikutnya' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('menonaktifkan tombol sebelumnya di halaman pertama dan berikutnya di halaman terakhir', () => {
    const { rerender } = render(<Pagination meta={meta()} onPageChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Halaman sebelumnya' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Halaman berikutnya' })).toBeEnabled();

    rerender(
      <Pagination
        meta={meta({ current_page: 4, from: 46, to: 52 })}
        onPageChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Halaman berikutnya' })).toBeDisabled();
  });

  it('memanggil onPerPageChange saat jumlah per halaman diganti', () => {
    const onPerPageChange = vi.fn();
    render(
      <Pagination meta={meta()} onPageChange={vi.fn()} onPerPageChange={onPerPageChange} />,
    );

    fireEvent.change(screen.getByLabelText('Jumlah item per halaman'), {
      target: { value: '25' },
    });
    expect(onPerPageChange).toHaveBeenCalledWith(25);
  });

  it('tidak merender apa pun bila meta kosong atau total nol', () => {
    const { container, rerender } = render(
      <Pagination meta={null} onPageChange={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(<Pagination meta={meta({ total: 0, from: null, to: null })} onPageChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
