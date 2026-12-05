import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Konfirmasi Kode OTP',
  description: 'Masukkan kode OTP untuk mengonfirmasi akun WarDrop kamu.',
};

export default function VerifyOtpLayout({ children }: { children: React.ReactNode }) {
  return children;
}
