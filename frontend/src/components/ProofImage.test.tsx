import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetchBlob } from '@/lib/api';
import ProofImage from './ProofImage';

vi.mock('@/lib/api', () => ({
  apiFetchBlob: vi.fn(),
}));

const apiFetchBlobMock = vi.mocked(apiFetchBlob);

beforeEach(() => {
  // Hanya tambahkan dua fungsi object-URL; konstruktor URL asli tetap
  // utuh karena next/image memakainya untuk mem-parse src.
  URL.createObjectURL = vi.fn(() => 'blob:mock-proof');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('ProofImage', () => {
  it('memuat bukti lewat endpoint terautentikasi dan menampilkannya sebagai blob', async () => {
    apiFetchBlobMock.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));

    render(<ProofImage path="/orders/WD-1/payment-proof" alt="Bukti transfer" />);

    await waitFor(() => {
      expect(screen.getByAltText('Bukti transfer')).toBeInTheDocument();
    });

    expect(apiFetchBlobMock).toHaveBeenCalledWith('/orders/WD-1/payment-proof');
    expect(screen.getByAltText('Bukti transfer')).toHaveAttribute('src', 'blob:mock-proof');
  });

  it('menampilkan pesan gagal bila file tidak dapat dimuat', async () => {
    apiFetchBlobMock.mockRejectedValue(new Error('404'));

    render(<ProofImage path="/admin/orders/9/payment-proof" alt="Bukti transfer" />);

    await waitFor(() => {
      expect(screen.getByText('Bukti transfer tidak dapat dimuat.')).toBeInTheDocument();
    });
  });
});
