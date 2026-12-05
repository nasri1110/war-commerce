import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RefundBadge } from './RefundBadge';

describe('RefundBadge', () => {
  it.each([
    ['pending', 'Refund Menunggu'],
    ['processing', 'Refund Diproses'],
    ['completed', 'Refund Selesai'],
    ['failed', 'Refund Gagal'],
  ])('menampilkan label "%s" untuk status refund %s', (status, label) => {
    render(<RefundBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('tidak tampil untuk pesanan tanpa refund', () => {
    const { container, rerender } = render(<RefundBadge status="none" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RefundBadge status={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RefundBadge />);
    expect(container).toBeEmptyDOMElement();
  });
});
