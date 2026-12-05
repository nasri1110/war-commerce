/**
 * Konfigurasi anti-bot Cloudflare Turnstile di frontend.
 *
 * Site key kosong = fitur nonaktif: widget tidak dirender dan payload
 * checkout tidak berubah (mode dev). Pasangan secret-nya diatur di
 * backend lewat TURNSTILE_SECRET_KEY.
 */
export function turnstileSiteKey(): string {
  return (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim();
}

export function turnstileEnabled(): boolean {
  return turnstileSiteKey() !== '';
}

/**
 * Pesan pengguna untuk error CAPTCHA dari backend. Mengembalikan null
 * untuk kode error lain (pemanggil memakai pesan bawaannya).
 */
export function captchaErrorMessage(errorCode: string | undefined): string | null {
  if (errorCode === 'CAPTCHA_FAILED') {
    return 'Verifikasi keamanan gagal atau sudah kedaluwarsa. Selesaikan verifikasi lalu coba lagi.';
  }
  if (errorCode === 'CAPTCHA_UNAVAILABLE') {
    return 'Verifikasi keamanan sedang tidak tersedia. Tunggu beberapa saat lalu coba lagi.';
  }
  return null;
}
