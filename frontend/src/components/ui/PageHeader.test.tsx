import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './PageHeader';

const ITEMS = [
  { id: 'orders', label: 'Pesanan', count: 2 },
  { id: 'products', label: 'Produk', count: 5 },
  { id: 'coupons', label: 'Kupon' },
] as const;

describe('Tabs', () => {
  it('menandai tab aktif dengan aria-selected dan tabIndex roving', () => {
    render(<Tabs items={[...ITEMS]} active="products" onChange={() => {}} ariaLabel="Panel admin" />);

    expect(screen.getByRole('tab', { name: /Produk/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Produk/ })).toHaveAttribute('tabIndex', '0');
    expect(screen.getByRole('tab', { name: /Pesanan/ })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: /Pesanan/ })).toHaveAttribute('tabIndex', '-1');
  });

  it('berpindah tab dengan tombol panah, Home, dan End', () => {
    const onChange = vi.fn();
    render(<Tabs items={[...ITEMS]} active="orders" onChange={onChange} ariaLabel="Panel admin" />);

    const orders = screen.getByRole('tab', { name: /Pesanan/ });
    fireEvent.keyDown(orders, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('products');

    fireEvent.keyDown(orders, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('coupons');

    fireEvent.keyDown(orders, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('coupons');

    fireEvent.keyDown(orders, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('orders');
  });

  it('mengabaikan tombol selain navigasi tab', () => {
    const onChange = vi.fn();
    render(<Tabs items={[...ITEMS]} active="orders" onChange={onChange} ariaLabel="Panel admin" />);

    fireEvent.keyDown(screen.getByRole('tab', { name: /Pesanan/ }), { key: 'a' });
    expect(onChange).not.toHaveBeenCalled();
  });
});
