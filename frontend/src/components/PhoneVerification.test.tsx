import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/context/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { PhoneVerification } from './PhoneVerification';

vi.mock('@/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status = 500,
      public errorCode = 'API_ERROR',
    ) {
      super(message);
    }
  },
}));

const useAuthMock = vi.mocked(useAuth);
const apiFetchMock = vi.mocked(apiFetch);
const refreshMeMock = vi.fn(async () => undefined);

const envelope = <T,>(data: T) => ({
  success: true,
  message: 'OK',
  data,
  meta: { server_time: new Date().toISOString() },
});

beforeEach(() => {
  vi.clearAllMocks();
  useAuthMock.mockReturnValue({ refreshMe: refreshMeMock } as never);
});

describe('PhoneVerification', () => {
  it('meminta kode lalu memverifikasi dan memanggil onVerified', async () => {
    apiFetchMock
      .mockResolvedValueOnce(envelope({ phone: '6281234567899', expires_minutes: 10 }) as never)
      .mockResolvedValueOnce(envelope({ phone_verified: true }) as never);
    const onVerified = vi.fn();

    render(<PhoneVerification phone="6281234567899" onVerified={onVerified} />);

    fireEvent.click(screen.getByRole('button', { name: /Kirim Kode OTP/ }));

    const codeInput = await screen.findByLabelText('Kode OTP 6 digit');
    expect(apiFetchMock).toHaveBeenCalledWith('/phone/send-otp', { method: 'POST' });

    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verifikasi Nomor HP/ }));

    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(apiFetchMock).toHaveBeenCalledWith('/phone/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ code: '123456' }),
    });
    expect(refreshMeMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/berhasil diverifikasi/)).toBeInTheDocument();
  });

  it('menampilkan pesan backend bila kode salah', async () => {
    apiFetchMock
      .mockResolvedValueOnce(envelope({ phone: '6281234567899', expires_minutes: 10 }) as never)
      .mockRejectedValueOnce(new ApiError('Kode OTP salah.', 422, 'OTP_MISMATCH'));

    render(<PhoneVerification phone="6281234567899" />);

    fireEvent.click(screen.getByRole('button', { name: /Kirim Kode OTP/ }));
    const codeInput = await screen.findByLabelText('Kode OTP 6 digit');
    fireEvent.change(codeInput, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: /Verifikasi Nomor HP/ }));

    expect(await screen.findByText('Kode OTP salah.')).toBeInTheDocument();
  });

  it('tanpa nomor HP menampilkan petunjuk dan tidak ada tombol kirim', () => {
    render(<PhoneVerification phone={null} />);

    expect(screen.getByText(/belum memiliki nomor HP/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Kirim Kode OTP/ })).not.toBeInTheDocument();
  });
});
