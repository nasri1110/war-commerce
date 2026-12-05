import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from '@/lib/api';
import { RefundPanel } from './RefundPanel';
import type { Order } from '@/types/api';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status = 500,
      public errorCode = 'API_ERROR',
      public errors: Record<string, string[]> = {},
    ) {
      super(message);
    }
  },
}));

const apiFetchMock = vi.mocked(apiFetch);

const envelope = <T,>(data: T) => ({
  success: true,
  message: 'OK',
  data,
  meta: { server_time: new Date().toISOString() },
});

const makeOrder = (patch: Partial<Order> = {}): Order =>
  ({
    id: 7,
    order_number: 'WD-TEST-1',
    user_id: 3,
    war_event_id: null,
    shipping_address_snapshot: {
      id: 1,
      label: 'Rumah',
      recipient_name: 'Arif',
      phone: '081200000000',
      province: 'Jawa Barat',
      city: 'Bandung',
      district: 'Baleendah',
      postal_code: '40375',
      full_address: 'Jl. Test No. 1',
      is_default: true,
    },
    courier_code: 'jne',
    courier_service: 'REG',
    shipping_cost: 10000,
    subtotal: 100000,
    service_fee: 0,
    total_amount: 110000,
    payment_method: 'va',
    status: 'paid',
    tracking_number: null,
    notes: null,
    expires_at: null,
    paid_at: '2026-12-05T10:00:00Z',
    shipped_at: null,
    completed_at: null,
    created_at: '2026-12-05T09:00:00Z',
    items: [],
    refund_status: 'pending',
    refund_amount: 110000,
    refund_method: 'gateway',
    refund_account: null,
    ...patch,
  }) as Order;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('RefundPanel', () => {
  it('tidak tampil untuk pesanan QRIS tanpa refund (tidak ada aksi pembeli)', () => {
    const { container } = render(
      <RefundPanel
        order={makeOrder({ refund_status: 'none', payment_method: 'qris', refund_method: null })}
        onChanged={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('pesanan VA lunas tanpa refund menampilkan form rekening tujuan sejak awal', () => {
    render(
      <RefundPanel
        order={makeOrder({ refund_status: 'none', refund_method: null })}
        onChanged={vi.fn()}
      />,
    );
    expect(screen.getByText(/Isi rekening tujuan/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan Rekening Tujuan' })).toBeInTheDocument();
  });

  it('refund VA pending menampilkan form rekening tujuan dan mengirim payload bersih', async () => {
    const updated = makeOrder({
      refund_account: { bank: 'BCA', account_number: '••••7890', account_name: 'Arif' },
    });
    apiFetchMock.mockResolvedValueOnce(envelope(updated) as never);
    const onChanged = vi.fn();

    render(<RefundPanel order={makeOrder()} onChanged={onChanged} />);

    expect(screen.getByText(/Isi rekening tujuan/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Nomor Rekening/), { target: { value: '1234-5678 90' } });
    fireEvent.change(screen.getByLabelText(/Nama Pemilik Rekening/), { target: { value: 'Arif' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Rekening Tujuan' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(updated));
    expect(apiFetchMock).toHaveBeenCalledWith('/orders/WD-TEST-1/refund-account', {
      method: 'POST',
      body: JSON.stringify({ bank: 'BCA', account_number: '1234567890', account_name: 'Arif' }),
    });
  });

  it('validasi frontend menolak nomor rekening tidak valid tanpa memanggil API', async () => {
    render(<RefundPanel order={makeOrder()} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/Nomor Rekening/), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText(/Nama Pemilik Rekening/), { target: { value: 'Arif' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Rekening Tujuan' }));

    expect(await screen.findByText('Nomor rekening harus 6–20 digit.')).toBeInTheDocument();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('error validasi server ditampilkan pada field terkait', async () => {
    apiFetchMock.mockRejectedValueOnce(
      new ApiError('Data tidak valid.', 422, 'VALIDATION_ERROR', {
        account_number: ['Nomor rekening tidak terdaftar.'],
      }) as never,
    );

    render(<RefundPanel order={makeOrder()} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/Nomor Rekening/), { target: { value: '1234567890' } });
    fireEvent.change(screen.getByLabelText(/Nama Pemilik Rekening/), { target: { value: 'Arif' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Rekening Tujuan' }));

    expect(await screen.findByText('Nomor rekening tidak terdaftar.')).toBeInTheDocument();
  });

  it('COD pending menampilkan pilihan radio dan mengirim pilihan saldo toko', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope({}) as never);
    const onChanged = vi.fn();

    render(
      <RefundPanel
        order={makeOrder({ payment_method: 'cod', refund_method: null })}
        onChanged={onChanged}
      />,
    );

    expect(screen.getByText('Transfer ke rekening saya')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Saldo toko/));
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Pilihan Refund' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith());
    expect(apiFetchMock).toHaveBeenCalledWith('/orders/WD-TEST-1/refund-choice', {
      method: 'POST',
      body: JSON.stringify({ choice: 'store_credit' }),
    });
  });

  it('refund selesai menampilkan nominal, metode, waktu, dan referensi', () => {
    render(
      <RefundPanel
        order={makeOrder({
          status: 'cancelled',
          refund_status: 'completed',
          refunded_at: '2026-12-05T12:00:00Z',
          refund_reference: 'RF-123',
          refund_account_bank: 'bca',
          refund_account_number_masked: '****7890',
          refund_account_name: 'Arif',
        })}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.getByText(/Refund selesai/)).toBeInTheDocument();
    expect(screen.getAllByText(/Otomatis via Payment Gateway/).length).toBeGreaterThan(0);
    expect(screen.getByText(/RF-123/)).toBeInTheDocument();
    expect(screen.getByText(/BCA \*\*\*\*7890 a\.n\. Arif/)).toBeInTheDocument();
  });

  it('refund gagal menampilkan alasan dari server', () => {
    render(
      <RefundPanel
        order={makeOrder({ refund_status: 'failed', refund_failure_reason: 'Rekening tujuan tidak valid' })}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.getByText(/Rekening tujuan tidak valid/)).toBeInTheDocument();
    expect(screen.getByText(/hubungi admin toko/)).toBeInTheDocument();
  });
});
