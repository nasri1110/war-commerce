import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ShippingLabel as ShippingLabelData } from '@/types/api';
import { ShippingLabel } from './ShippingLabel';

function makeLabel(overrides: Partial<ShippingLabelData> = {}): ShippingLabelData {
  return {
    order_id: 7,
    order_number: 'WD-20261205-0007',
    order_date: '2026-12-05T03:00:00.000000Z',
    status: 'processing',
    sender: { name: 'WarDrop Official', address: 'Jl. Merdeka No. 10, Bandung' },
    recipient: {
      name: 'Budi Santoso',
      phone: '081234567899',
      full_address: 'Jl. Sudirman No. 1',
      district: 'Setiabudi',
      city: 'Jakarta Selatan',
      province: 'DKI Jakarta',
      postal_code: '12910',
      address_line: 'Jl. Sudirman No. 1, Setiabudi, Jakarta Selatan, DKI Jakarta, 12910',
    },
    courier: { code: 'jne', service: 'REG', label: 'JNE REG' },
    tracking_number: null,
    total_weight_gram: 1200,
    billable_weight_kg: 2,
    item_count: 2,
    items: [
      {
        product_name: 'Hoodie Oversize',
        variant_name: 'Size L',
        sku: 'HD-L',
        qty: 2,
        unit_price: 200000,
        line_total: 400000,
        weight_gram: 600,
        total_weight_gram: 1200,
      },
    ],
    payment: { method: 'cod', method_label: 'COD (Bayar di Tempat)', is_cod: true, cod_amount_due: 436000 },
    totals: {
      subtotal: 400000,
      discount_amount: 0,
      coupon_code: null,
      shipping_cost: 36000,
      service_fee: 0,
      store_credit_used: 0,
      total_amount: 436000,
    },
    notes: null,
    ...overrides,
  };
}

describe('ShippingLabel', () => {
  it('menampilkan pengirim, penerima, kurir, berat, dan isi paket', () => {
    render(<ShippingLabel label={makeLabel()} />);

    expect(screen.getByText('WarDrop Official')).toBeInTheDocument();
    expect(screen.getByText('Jl. Merdeka No. 10, Bandung')).toBeInTheDocument();
    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.getByText('081234567899')).toBeInTheDocument();
    expect(
      screen.getByText('Jl. Sudirman No. 1, Setiabudi, Jakarta Selatan, DKI Jakarta, 12910'),
    ).toBeInTheDocument();
    expect(screen.getByText('JNE REG')).toBeInTheDocument();
    expect(screen.getByText('WD-20261205-0007')).toBeInTheDocument();
    expect(screen.getByText(/1\.200 gram/)).toBeInTheDocument();
    expect(screen.getByText('Hoodie Oversize')).toBeInTheDocument();
    expect(screen.getByText(/Size L/)).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();
  });

  it('menampilkan badge COD dengan nominal tagihan untuk pesanan COD', () => {
    render(<ShippingLabel label={makeLabel()} />);

    expect(screen.getByText(/COD — Tagih/)).toBeInTheDocument();
    // Nominal tagihan tampil di badge COD dan baris Total invoice.
    expect(screen.getAllByText(/436\.000/).length).toBeGreaterThanOrEqual(2);
  });

  it('pesanan non-COD tidak menampilkan tagihan COD', () => {
    render(
      <ShippingLabel
        label={makeLabel({
          payment: { method: 'qris', method_label: 'QRIS', is_cod: false, cod_amount_due: null },
        })}
      />,
    );

    expect(screen.queryByText(/COD — Tagih/)).not.toBeInTheDocument();
    expect(screen.getByText('Non-COD')).toBeInTheDocument();
    expect(screen.getByText('QRIS')).toBeInTheDocument();
  });

  it('menampilkan nomor resi dan catatan bila ada', () => {
    render(
      <ShippingLabel
        label={makeLabel({ tracking_number: 'JNE1234567890', notes: 'Titip di satpam.' })}
      />,
    );

    expect(screen.getByText(/JNE1234567890/)).toBeInTheDocument();
    expect(screen.getByText(/Titip di satpam\./)).toBeInTheDocument();
  });

  it('menampilkan baris diskon hanya bila ada diskon', () => {
    const { rerender } = render(<ShippingLabel label={makeLabel()} />);
    expect(screen.queryByText(/Diskon/)).not.toBeInTheDocument();

    rerender(
      <ShippingLabel
        label={makeLabel({
          totals: {
            subtotal: 400000,
            discount_amount: 20000,
            coupon_code: 'HEMAT20',
            shipping_cost: 36000,
            service_fee: 0,
            store_credit_used: 0,
            total_amount: 416000,
          },
        })}
      />,
    );
    expect(screen.getByText(/Diskon \(HEMAT20\)/)).toBeInTheDocument();
  });

  it('menghormati ukuran kertas thermal', () => {
    const { container } = render(<ShippingLabel label={makeLabel()} size="thermal" />);
    const article = container.querySelector('article');
    // jsdom mengonversi mm ke px pada computed style; periksa atribut style mentah.
    expect(article?.getAttribute('style')).toContain('width: 100mm');
    expect(article?.getAttribute('style')).toContain('height: 150mm');
  });
});
