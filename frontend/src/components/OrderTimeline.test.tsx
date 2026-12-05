import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '@/types/api';
import { OrderTimeline } from './OrderTimeline';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 1,
    order_number: 'WD-TEST-1',
    user_id: 7,
    war_event_id: null,
    shipping_address_snapshot: {
      id: 1,
      label: 'Rumah',
      recipient_name: 'Budi Santoso',
      phone: '081234567899',
      province: 'DKI Jakarta',
      city: 'Jakarta Selatan',
      district: 'Setiabudi',
      postal_code: '12910',
      full_address: 'Jl. Sudirman No. 1',
      is_default: true,
    },
    courier_code: 'jne',
    courier_service: 'REG',
    shipping_cost: 10000,
    subtotal: 200000,
    service_fee: 0,
    total_amount: 210000,
    payment_method: 'qris',
    status: 'pending_payment',
    tracking_number: null,
    notes: null,
    expires_at: null,
    paid_at: null,
    shipped_at: null,
    completed_at: null,
    created_at: '2026-12-05T03:00:00.000000Z',
    items: [],
    payment: null,
    timeline: [{ status: 'pending_payment', at: '2026-12-05T03:00:00.000000Z' }],
    ...overrides,
  };
}

describe('OrderTimeline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('menampilkan tahap berjalan untuk pesanan menunggu pembayaran', () => {
    render(<OrderTimeline order={makeOrder()} />);

    expect(screen.getByText('Pesanan Dibuat')).toBeInTheDocument();
    expect(screen.getByText('Menunggu Pembayaran')).toBeInTheDocument();
    expect(screen.getByText('Berlangsung')).toBeInTheDocument();
    expect(screen.getByText('Dikirim')).toBeInTheDocument();
    expect(screen.queryByText('Salin Resi')).not.toBeInTheDocument();
  });

  it('menampilkan nomor resi dan nama kurir untuk pesanan dikirim, dengan tombol salin', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <OrderTimeline
        order={makeOrder({
          status: 'shipped',
          tracking_number: 'JNE1234567890',
          paid_at: '2026-12-05T03:05:00.000000Z',
          shipped_at: '2026-12-05T08:00:00.000000Z',
          timeline: [
            { status: 'pending_payment', at: '2026-12-05T03:00:00.000000Z' },
            { status: 'paid', at: '2026-12-05T03:05:00.000000Z' },
            { status: 'processing', at: '2026-12-05T04:00:00.000000Z' },
            { status: 'shipped', at: '2026-12-05T08:00:00.000000Z' },
          ],
        })}
      />,
    );

    expect(screen.getByText('JNE1234567890')).toBeInTheDocument();
    expect(screen.getAllByText(/JNE/).length).toBeGreaterThan(0);
    expect(screen.getByText('Pembayaran Lunas')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Salin Resi'));
    await waitFor(() => expect(screen.getByText('Tersalin')).toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith('JNE1234567890');
  });

  it('pesanan dibatalkan menampilkan banner dan timeline berhenti tanpa tahap dikirim', () => {
    render(
      <OrderTimeline
        order={makeOrder({
          status: 'cancelled',
          timeline: [
            { status: 'pending_payment', at: '2026-12-05T03:00:00.000000Z' },
            { status: 'cancelled', at: '2026-12-05T03:20:00.000000Z' },
          ],
        })}
      />,
    );

    expect(screen.getAllByText('Pesanan Dibatalkan').length).toBeGreaterThan(0);
    expect(screen.getByText('Timeline berhenti di sini.')).toBeInTheDocument();
    expect(screen.queryByText('Dikirim')).not.toBeInTheDocument();
    expect(screen.queryByText('Selesai')).not.toBeInTheDocument();
  });

  it('pesanan ditolak menampilkan alasan penolakan', () => {
    render(
      <OrderTimeline
        order={makeOrder({
          status: 'rejected',
          rejection_reason: 'Kuota rilis sudah penuh.',
          timeline: [
            { status: 'pending_approval', at: '2026-12-05T03:00:00.000000Z' },
            { status: 'rejected', at: '2026-12-05T03:30:00.000000Z' },
          ],
        })}
      />,
    );

    expect(screen.getAllByText('Pesanan Ditolak Admin').length).toBeGreaterThan(0);
    expect(screen.getByText(/Kuota rilis sudah penuh\./)).toBeInTheDocument();
    expect(screen.getByText('Menunggu Persetujuan Admin')).toBeInTheDocument();
  });

  it('pesanan COD tidak menampilkan tahap pembayaran', () => {
    render(
      <OrderTimeline
        order={makeOrder({
          payment_method: 'cod',
          status: 'processing',
          timeline: [{ status: 'processing', at: '2026-12-05T03:00:00.000000Z' }],
        })}
      />,
    );

    expect(screen.queryByText('Menunggu Pembayaran')).not.toBeInTheDocument();
    expect(screen.queryByText('Pembayaran Lunas')).not.toBeInTheDocument();
    expect(screen.getByText('Diproses Penjual')).toBeInTheDocument();
  });
});
