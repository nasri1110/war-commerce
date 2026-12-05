import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-system', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'ui-sans-system', 'sans-serif'],
      },
      colors: {
        // Aksen "brass" — sentuhan eksklusif WarDrop, dipakai hemat untuk
        // eyebrow label, ikon statistik, dan indikator aktif. Bukan untuk teks isi.
        brass: {
          50: '#faf6ee',
          100: '#f4ecda',
          200: '#e9d8b6',
          300: '#dcbf8c',
          400: '#cda35f',
          500: '#bd8c3d',
          600: '#a2712f',
          700: '#845a27',
          800: '#6b4924',
          900: '#583d21',
        },
      },
      boxShadow: {
        // Bayangan berlapis lembut untuk permukaan premium (kartu, panel).
        premium: '0 1px 2px rgba(16, 16, 14, 0.04), 0 12px 32px -16px rgba(16, 16, 14, 0.14)',
        lift: '0 2px 4px rgba(16, 16, 14, 0.05), 0 20px 44px -16px rgba(16, 16, 14, 0.22)',
        soft: '0 1px 2px rgba(16, 16, 14, 0.05)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'scale-in': {
          '0%': { opacity: '0', transform: 'scale(0.96) translateY(6px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        'toast-in': {
          '0%': { opacity: '0', transform: 'translateY(10px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        // 'backwards' (bukan 'both'): transform akhir tidak dipertahankan, agar
        // elemen fixed (modal/toast) di dalam halaman tetap relatif ke viewport.
        'fade-up': 'fade-up 0.35s cubic-bezier(0.22, 1, 0.36, 1) backwards',
        'scale-in': 'scale-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both',
        'toast-in': 'toast-in 0.25s cubic-bezier(0.22, 1, 0.36, 1) both',
      },
    },
  },
  plugins: [],
};

export default config;
