import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { OrderStatus } from '@/types/api';
import { StatusBadge } from './StatusBadge';

const KASUS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'pending_approval', label: 'Menunggu Persetujuan' },
  { status: 'pending_payment', label: 'Menunggu Bayar' },
  { status: 'paid', label: 'Lunas' },
  { status: 'processing', label: 'Diproses' },
  { status: 'shipped', label: 'Dikirim' },
  { status: 'completed', label: 'Selesai' },
  { status: 'cancelled', label: 'Dibatalkan' },
  { status: 'expired', label: 'Kedaluwarsa' },
  { status: 'rejected', label: 'Ditolak Admin' },
];

describe('StatusBadge', () => {
  it.each(KASUS)('menampilkan label "$label" untuk status $status', ({ status, label }) => {
    render(<StatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('menampilkan status mentah untuk status yang tidak dikenal', () => {
    render(<StatusBadge status={'status_baru' as OrderStatus} />);
    expect(screen.getByText('status_baru')).toBeInTheDocument();
  });
});
