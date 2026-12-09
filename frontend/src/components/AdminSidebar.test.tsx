import { fireEvent, render, screen, within } from '@testing-library/react';
import { Package, ShoppingBag, TicketPercent } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { AdminSidebar } from './AdminSidebar';

const ITEMS = [
  { id: 'orders', label: 'Pesanan', count: 12, icon: ShoppingBag },
  { id: 'products', label: 'Produk', count: 8, icon: Package },
  { id: 'coupons', label: 'Kupon', icon: TicketPercent },
] as const;

describe('AdminSidebar', () => {
  it('menandai menu aktif dan menampilkan jumlah item', () => {
    render(<AdminSidebar items={[...ITEMS]} active="products" onChange={() => {}} />);

    const nav = screen.getByRole('navigation', { name: 'Menu panel admin' });
    expect(within(nav).getByRole('button', { name: /Produk/ })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: /Pesanan/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('memanggil onChange saat menu lain dipilih', () => {
    const onChange = vi.fn();
    render(<AdminSidebar items={[...ITEMS]} active="orders" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: /Kupon/ }));

    expect(onChange).toHaveBeenCalledWith('coupons');
  });

  it('merender menu ber-href sebagai tautan halaman', () => {
    render(
      <AdminSidebar
        items={[{ id: 'products', label: 'Produk', count: 8, icon: Package, href: '/admin/products' }]}
        active="products"
      />,
    );

    const link = screen.getByRole('link', { name: /Produk/ });
    expect(link).toHaveAttribute('href', '/admin/products');
    expect(link).toHaveAttribute('aria-current', 'page');
  });

  it('membuka dan menutup daftar menu pada tampilan mobile', () => {
    render(<AdminSidebar items={[...ITEMS]} active="orders" onChange={() => {}} />);

    const toggle = screen.getByRole('button', { name: /Menu Admin.*Pesanan/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Produk/ }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
