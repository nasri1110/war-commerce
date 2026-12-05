import { afterEach, describe, expect, it, vi } from 'vitest';
import { captchaErrorMessage, turnstileEnabled, turnstileSiteKey } from './turnstile';

describe('turnstile config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('nonaktif bila site key kosong (mode dev)', () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '');
    expect(turnstileSiteKey()).toBe('');
    expect(turnstileEnabled()).toBe(false);
  });

  it('nonaktif bila site key hanya spasi', () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '   ');
    expect(turnstileEnabled()).toBe(false);
  });

  it('aktif bila site key diatur', () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '0x4AAAAAAA-test');
    expect(turnstileSiteKey()).toBe('0x4AAAAAAA-test');
    expect(turnstileEnabled()).toBe(true);
  });
});

describe('captchaErrorMessage', () => {
  it('memetakan CAPTCHA_FAILED ke pesan yang jelas', () => {
    expect(captchaErrorMessage('CAPTCHA_FAILED')).toMatch(/verifikasi keamanan gagal/i);
  });

  it('memetakan CAPTCHA_UNAVAILABLE ke pesan yang jelas', () => {
    expect(captchaErrorMessage('CAPTCHA_UNAVAILABLE')).toMatch(/tidak tersedia/i);
  });

  it('mengembalikan null untuk kode error lain', () => {
    expect(captchaErrorMessage('OUT_OF_STOCK')).toBeNull();
    expect(captchaErrorMessage(undefined)).toBeNull();
  });
});
