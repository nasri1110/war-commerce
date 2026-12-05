'use client';

import { useState } from 'react';
import { Save, X } from 'lucide-react';
import { Button, Field, Input, Switch, Textarea } from '@/components/ui';

export interface AddressFormValues {
  label: string;
  recipient_name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  postal_code: string;
  full_address: string;
  is_default: boolean;
}

export const emptyAddressFormValues: AddressFormValues = {
  label: '',
  recipient_name: '',
  phone: '',
  province: '',
  city: '',
  district: '',
  postal_code: '',
  full_address: '',
  is_default: false,
};

/** Batas panjang mengikuti validasi backend AddressController::validateAddress. */
const LIMITS: Record<keyof Omit<AddressFormValues, 'is_default'>, number> = {
  label: 50,
  recipient_name: 120,
  phone: 25,
  province: 100,
  city: 100,
  district: 100,
  postal_code: 15,
  full_address: 500,
};

const FIELD_LABELS: Record<keyof typeof LIMITS, string> = {
  label: 'Label alamat',
  recipient_name: 'Nama penerima',
  phone: 'Nomor telepon',
  province: 'Provinsi',
  city: 'Kota/Kabupaten',
  district: 'Kecamatan',
  postal_code: 'Kode pos',
  full_address: 'Alamat lengkap',
};

type AddressFieldErrors = Partial<Record<keyof typeof LIMITS, string>>;

export function validateAddressForm(values: AddressFormValues): AddressFieldErrors {
  const errors: AddressFieldErrors = {};
  (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).forEach((key) => {
    const value = values[key].trim();
    if (!value) {
      errors[key] = `${FIELD_LABELS[key]} wajib diisi.`;
    } else if (value.length > LIMITS[key]) {
      errors[key] = `${FIELD_LABELS[key]} maksimal ${LIMITS[key]} karakter.`;
    }
  });
  return errors;
}

interface AddressFormProps {
  initialValues?: AddressFormValues;
  onSubmit: (values: AddressFormValues) => void | Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
  busy?: boolean;
  /** Awalan id input agar unik bila form dipakai lebih dari sekali dalam satu halaman. */
  idPrefix?: string;
}

/**
 * Form alamat pengiriman bersama (profil pembeli). Field dan batas panjang
 * mengikuti validasi backend; nilai di-trim sebelum diserahkan ke pemanggil.
 * Beri `key` berbeda dari pemanggil untuk mereset form (mis. saat ganti alamat yang diedit).
 */
export function AddressForm({
  initialValues,
  onSubmit,
  onCancel,
  submitLabel = 'Simpan Alamat',
  busy = false,
  idPrefix = 'address',
}: AddressFormProps) {
  const [values, setValues] = useState<AddressFormValues>(initialValues ?? emptyAddressFormValues);
  const [errors, setErrors] = useState<AddressFieldErrors>({});

  const setField = (key: keyof AddressFormValues, value: string | boolean) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed: AddressFormValues = {
      label: values.label.trim(),
      recipient_name: values.recipient_name.trim(),
      phone: values.phone.trim(),
      province: values.province.trim(),
      city: values.city.trim(),
      district: values.district.trim(),
      postal_code: values.postal_code.trim(),
      full_address: values.full_address.trim(),
      is_default: values.is_default,
    };
    const validationErrors = validateAddressForm(trimmed);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;
    void onSubmit(trimmed);
  };

  const fieldId = (key: string) => `${idPrefix}-${key}`;

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Label Alamat *" htmlFor={fieldId('label')} error={errors.label}>
        <Input
          id={fieldId('label')}
          required
          maxLength={LIMITS.label}
          placeholder="Rumah / Kantor"
          value={values.label}
          onChange={(e) => setField('label', e.target.value)}
        />
      </Field>
      <Field label="Nama Penerima *" htmlFor={fieldId('recipient_name')} error={errors.recipient_name}>
        <Input
          id={fieldId('recipient_name')}
          required
          maxLength={LIMITS.recipient_name}
          placeholder="Nama penerima paket"
          value={values.recipient_name}
          onChange={(e) => setField('recipient_name', e.target.value)}
        />
      </Field>
      <Field label="No. Telepon / WA *" htmlFor={fieldId('phone')} error={errors.phone}>
        <Input
          id={fieldId('phone')}
          required
          maxLength={LIMITS.phone}
          placeholder="08xxxxxxxxxx"
          value={values.phone}
          onChange={(e) => setField('phone', e.target.value)}
        />
      </Field>
      <Field label="Provinsi *" htmlFor={fieldId('province')} error={errors.province}>
        <Input
          id={fieldId('province')}
          required
          maxLength={LIMITS.province}
          placeholder="Provinsi"
          value={values.province}
          onChange={(e) => setField('province', e.target.value)}
        />
      </Field>
      <Field label="Kota/Kabupaten *" htmlFor={fieldId('city')} error={errors.city}>
        <Input
          id={fieldId('city')}
          required
          maxLength={LIMITS.city}
          placeholder="Kota/Kabupaten"
          value={values.city}
          onChange={(e) => setField('city', e.target.value)}
        />
      </Field>
      <Field label="Kecamatan *" htmlFor={fieldId('district')} error={errors.district}>
        <Input
          id={fieldId('district')}
          required
          maxLength={LIMITS.district}
          placeholder="Kecamatan"
          value={values.district}
          onChange={(e) => setField('district', e.target.value)}
        />
      </Field>
      <Field label="Kode Pos *" htmlFor={fieldId('postal_code')} error={errors.postal_code}>
        <Input
          id={fieldId('postal_code')}
          required
          maxLength={LIMITS.postal_code}
          placeholder="Kode pos"
          value={values.postal_code}
          onChange={(e) => setField('postal_code', e.target.value)}
        />
      </Field>
      <Field
        label="Alamat Lengkap *"
        htmlFor={fieldId('full_address')}
        error={errors.full_address}
        className="sm:col-span-2"
      >
        <Textarea
          id={fieldId('full_address')}
          required
          maxLength={LIMITS.full_address}
          rows={2}
          placeholder="Jalan, nomor rumah, RT/RW, patokan"
          value={values.full_address}
          onChange={(e) => setField('full_address', e.target.value)}
        />
      </Field>

      <div className="sm:col-span-2">
        <Switch
          checked={values.is_default}
          onChange={(checked) => setField('is_default', checked)}
          label="Jadikan alamat utama"
          description="Alamat utama otomatis terpilih saat checkout."
        />
      </div>

      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          <Save className="h-4 w-4" strokeWidth={2} />
          {busy ? 'Menyimpan...' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
            <X className="h-4 w-4" strokeWidth={2} />
            Batal
          </Button>
        )}
      </div>
    </form>
  );
}
