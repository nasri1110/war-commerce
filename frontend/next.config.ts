import type { NextConfig } from 'next';

// Origin API backend untuk connect-src CSP (diambil dari env build yang
// sama dengan yang dipakai aplikasi). Bila tidak terparse, CSP hanya
// mengizinkan 'self'.
function apiOrigin(): string | null {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1').origin;
  } catch {
    return null;
  }
}

const isDev = process.env.NODE_ENV !== 'production';

const connectSrc = [
  "'self'",
  apiOrigin(),
  'https://challenges.cloudflare.com',
  // HMR dev server memakai websocket; production tidak membutuhkannya.
  ...(isDev ? ['ws:', 'wss:'] : []),
]
  .filter((value): value is string => Boolean(value))
  .join(' ');

// CSP pragmatis untuk aplikasi ini: skrip hanya dari origin sendiri
// (+ Turnstile), tanpa eval; gambar boleh https karena thumbnail
// produk dapat berupa URL eksternal yang diisi admin; objek & framing
// dimatikan. 'unsafe-inline' untuk script/style dibutuhkan runtime
// Next.js dan Tailwind. Khusus development, react-refresh/HMR Next.js
// memakai eval, jadi 'unsafe-eval' hanya ditambahkan di dev —
// production tetap ketat tanpa eval.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  // Origin API ikut diizinkan agar foto unggahan admin dari storage
  // backend (http://localhost:8000/storage/... di dev) tidak terblokir;
  // di production origin itu https dan sudah tercakup 'https:'.
  `img-src 'self' data: blob: https:${apiOrigin() ? ` ${apiOrigin()}` : ''}`,
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  'frame-src https://challenges.cloudflare.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // Hanya dihormati browser pada koneksi HTTPS; aman dikirim selalu.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
