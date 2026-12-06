# Checklist Keamanan Go-Live WarDrop

Checklist ini melengkapi audit keamanan kode (2026-12-06). Item di sini
adalah hal infrastruktur/konfigurasi production yang **tidak bisa
diverifikasi dari repo** — centang satu per satu saat deploy ke VPS.

## Environment production (backend/.env.production)

- [ ] `APP_ENV=production`, `APP_DEBUG=false`, `LOG_LEVEL=warning` (bukan `debug`).
- [ ] `APP_KEY` digenerate baru untuk production (jangan pakai key dev).
- [ ] `PAYMENT_DRIVER=midtrans` bila QRIS/VA diaktifkan (charge/refund
      gateway ditolak 503 bila driver masih mock — fail-fast sudah di kode).
      Untuk toko transfer-manual + COD saja, mock boleh dibiarkan karena
      alur itu tidak melewati gateway.
- [ ] `ALLOW_PAYMENT_SIMULATION=false` (endpoint simulate-pay juga
      hard-disabled di luar local/testing).
- [ ] `MIDTRANS_SERVER_KEY` production (bukan sandbox), `MIDTRANS_IS_PRODUCTION=true`.
- [ ] `TURNSTILE_SECRET_KEY` diisi + `NEXT_PUBLIC_TURNSTILE_SITE_KEY` di frontend.
- [ ] SMTP asli untuk OTP email (dev memakai mailpit).
- [ ] Masa berlaku token sesuai kebijakan: `SANCTUM_ACCESS_TOKEN_EXPIRATION_MINUTES`
      (default 60 = 1 jam) dan `SANCTUM_REFRESH_TOKEN_EXPIRATION_MINUTES`
      (default 43200 = 30 hari). Pola token enterprise: access token
      berumur pendek (ability `api:access`), refresh token berumur
      panjang (ability `token:refresh` saja) yang dirotasi setiap
      dipakai di `POST /auth/refresh`; pemakaian ulang refresh token
      lama mencabut semua token pengguna (reuse detection). Env lama
      `SANCTUM_TOKEN_EXPIRATION_MINUTES` masih dihormati sebagai
      fallback masa berlaku refresh token.
- [ ] `CORS_ALLOWED_ORIGINS` hanya domain frontend production.
- [ ] `SANCTUM_STATEFUL_DOMAINS` hanya domain production.
- [ ] Password PostgreSQL & Redis kuat dan unik (bukan contoh di .env.example).
- [ ] `PHONE_OTP_DRIVER=http` + kredensial gateway SMS bila verifikasi HP diaktifkan.

## Frontend build production

- [ ] `NEXT_PUBLIC_DEMO_MODE=false` (tombol login demo mati).
- [ ] `NEXT_PUBLIC_API_URL` menunjuk API production (HTTPS).
- [ ] Tidak ada secret di variabel `NEXT_PUBLIC_*` (semua terbaca publik).

## Jaringan & TLS (VPS)

- [ ] HTTPS di semua domain (Cloudflare Tunnel / reverse proxy), HTTP → HTTPS redirect.
- [ ] TLS 1.2+ saja; verifikasi dengan SSL Labs setelah deploy.
- [ ] HSTS aktif di terminator TLS (frontend sudah mengirim header-nya).
- [ ] Dari internet hanya 80/443 yang terbuka. Port 8000 (nginx API) dan
      3000 (frontend) di docker-compose.prod.yml dibatasi ke localhost
      atau firewall bila tidak di belakang tunnel.
- [ ] PostgreSQL/Redis tidak ter-publish (sudah internal di compose prod).
- [ ] SSH key-only, password login mati, fail2ban/rate-limit.
- [ ] User database aplikasi least-privilege: pertimbangkan memisahkan
      user migrasi (DDL) dari user runtime (DML saja) — saat ini aplikasi
      memakai user pemilik database dari POSTGRES_USER.

## Data & backup

- [ ] Backup PostgreSQL terjadwal (pg_dump) + volume storage uploads,
      salinan di luar server (object storage / mesin lain), terenkripsi.
- [ ] Uji restore backup ke database sekali pakai sebelum go-live.
- [ ] Akun demo seeder tidak dibuat di production (seeder sudah
      digerbang local/testing; pastikan `db:seed` tidak dijalankan di prod).
- [ ] Isi Pengaturan Toko: nama/alamat toko (label pengiriman), rekening
      transfer manual, toggle metode pembayaran sesuai kesiapan klien.

## Monitoring

- [ ] Uptime probe eksternal ke `/up` dan halaman utama.
- [ ] Pantau log `auth.login_failed` / `auth.otp_verify_failed` (lonjakan = serangan).
- [ ] Pantau log `auth.refresh_reuse_detected` (refresh token lama dipakai
      ulang = indikasi pencurian token; semua sesi pengguna sudah
      dicabut otomatis saat kejadian).
- [ ] Alert disk penuh, queue menumpuk, sertifikat TLS < 30 hari.
- [ ] Review audit log owner secara berkala (aksi admin, refund, perubahan settings).

## Verifikasi pasca-deploy

- [ ] Buka `/.env`, `/.git/config`, `/storage/../.env` → harus 403/404.
- [ ] Request tanpa token ke endpoint terproteksi → 401 JSON (bukan 500).
- [ ] Webhook Midtrans tanpa signature → 403.
- [ ] Checkout QRIS/VA sandbox → production key benar-benar menagih.
- [ ] Load test war diulang di VPS (angka VM dev tidak representatif).
