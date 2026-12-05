import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AddressForm, emptyAddressFormValues, validateAddressForm, type AddressFormValues } from './AddressForm';

const validValues: AddressFormValues = {
  label: 'Rumah',
  recipient_name: 'Budi Santoso',
  phone: '081234567890',
  province: 'Jawa Barat',
  city: 'Kab. Bandung',
  district: 'Baleendah',
  postal_code: '40375',
  full_address: 'Jl. Merdeka No. 10, RT 01/RW 02',
  is_default: false,
};

function fillForm(values: AddressFormValues) {
  fireEvent.change(screen.getByLabelText('Label Alamat *'), { target: { value: values.label } });
  fireEvent.change(screen.getByLabelText('Nama Penerima *'), { target: { value: values.recipient_name } });
  fireEvent.change(screen.getByLabelText('No. Telepon / WA *'), { target: { value: values.phone } });
  fireEvent.change(screen.getByLabelText('Provinsi *'), { target: { value: values.province } });
  fireEvent.change(screen.getByLabelText('Kota/Kabupaten *'), { target: { value: values.city } });
  fireEvent.change(screen.getByLabelText('Kecamatan *'), { target: { value: values.district } });
  fireEvent.change(screen.getByLabelText('Kode Pos *'), { target: { value: values.postal_code } });
  fireEvent.change(screen.getByLabelText('Alamat Lengkap *'), { target: { value: values.full_address } });
}

describe('validateAddressForm', () => {
  it('menolak semua field kosong', () => {
    const errors = validateAddressForm(emptyAddressFormValues);
    expect(Object.keys(errors)).toHaveLength(8);
  });

  it('menolak nilai yang melebihi batas backend', () => {
    const errors = validateAddressForm({ ...validValues, postal_code: '1'.repeat(16) });
    expect(errors.postal_code).toMatch(/maksimal 15 karakter/);
  });

  it('menerima nilai lengkap yang valid', () => {
    expect(validateAddressForm(validValues)).toEqual({});
  });
});

describe('AddressForm', () => {
  it('menampilkan error dan tidak memanggil onSubmit saat form kosong', () => {
    const onSubmit = vi.fn();
    render(<AddressForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Alamat' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Label alamat wajib diisi.')).toBeInTheDocument();
    expect(screen.getByText('Alamat lengkap wajib diisi.')).toBeInTheDocument();
  });

  it('mengirim nilai yang sudah di-trim saat form valid', () => {
    const onSubmit = vi.fn();
    render(<AddressForm onSubmit={onSubmit} />);

    fillForm({ ...validValues, label: '  Rumah  ' });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Alamat' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(validValues);
  });

  it('switch alamat utama mengubah is_default pada nilai terkirim', () => {
    const onSubmit = vi.fn();
    render(<AddressForm onSubmit={onSubmit} initialValues={validValues} />);

    fireEvent.click(screen.getByRole('switch', { name: /Jadikan alamat utama/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Alamat' }));

    expect(onSubmit).toHaveBeenCalledWith({ ...validValues, is_default: true });
  });

  it('mengisi form dari initialValues untuk mode edit', () => {
    render(<AddressForm onSubmit={vi.fn()} initialValues={{ ...validValues, is_default: true }} />);

    expect(screen.getByLabelText('Label Alamat *')).toHaveValue('Rumah');
    expect(screen.getByLabelText('Nama Penerima *')).toHaveValue('Budi Santoso');
    expect(screen.getByLabelText('Alamat Lengkap *')).toHaveValue('Jl. Merdeka No. 10, RT 01/RW 02');
    expect(screen.getByRole('switch', { name: /Jadikan alamat utama/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('tombol batal memanggil onCancel', () => {
    const onCancel = vi.fn();
    render(<AddressForm onSubmit={vi.fn()} onCancel={onCancel} />);

    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
