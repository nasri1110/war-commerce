# WarDrop — E-Commerce War System (Laravel API + Next.js)

Platform e-commerce berbasis **War / Flash-Drop** untuk skala **1.000+ user terdaftar** dan **100–200+ klik bersamaan (*concurrent*)**, dibangun dengan arsitektur **Decoupled REST API (Laravel)** + **Custom Web App (Next.js App Router + TypeScript + Tailwind CSS)** tanpa panel template kaku.

---

## Fitur Utama

### 1. Role-Based Access Control (`Owner`, `Admin`, `User`)
- **User (Pembeli):** Registrasi & verifikasi OTP, login rate-limited, reset password OTP, buku alamat multi-alamat, katalog reguler & event *war* dengan *server-synced countdown*, keranjang belanja (*cart*), kalkulasi ongkos kirim, checkout (QRIS / Bank Virtual Account / COD ber-guardrail), halaman bayar *real-time*, pelacakan resi & riwayat order.
- **Admin (Operasional):** CRUD produk & varian, manajemen jadwal & kuota *war event* (termasuk sinkronisasi cache stok Redis), manajemen order & update status/resi pengiriman, blokir/buka akses COD per user untuk mencegah *hit-and-run*.
- **Owner (Eksekutif):** Dashboard analitik omzet & metode bayar (QRIS vs VA vs COD), tingkat konversi & kedaluwarsa event *war*, manajemen akun Admin, audit log aktivitas sensitif (*immutable*), dan pengaturan global toko.

### 2. Arsitektur Anti-Overselling & Concurrency War
1. **Per-User Checkout Lock (Redis):** Mencegah *double-order* saat user menekan tombol bayar berkali-kali + dukungan `Idempotency-Key`.
2. **Fast-Fail Redis Stock Gate (Lua Script):** Penurunan stok atomik di memori Redis sebelum menyentuh PostgreSQL; stok habis langsung ditolak dengan HTTP `409`.
3. **PostgreSQL ACID + Row Locking (`FOR UPDATE`):** Sumber kebenaran utama yang memeriksa jam aktif event, sisa stok, dan batas maksimal pembelian per user (`max_qty_per_user`).
4. **Auto-Expire Payment Worker (`ExpireUnpaidOrderJob`):** Order QRIS/VA yang tidak dibayar melewati batas waktu (default 15 menit) dibatalkan otomatis dan stoknya dikembalikan secara atomik ke PostgreSQL & Redis.
5. **Server-Time Synchronization:** Seluruh endpoint event menyertakan `server_time` agar *countdown* frontend tidak bisa diakali dengan mengubah jam perangkat user.

### 3. Pembayaran & Guardrail COD
- **QRIS & Bank Virtual Account (BCA, BNI, BRI, Mandiri, Permata):** Terintegrasi melalui abstraksi `PaymentGatewayInterface` (`Midtrans` Core API adapter + `mock` interactive simulator untuk development/demo klien + verifikasi signature SHA-512 webhook idempoten).
- **COD dengan Proteksi Risiko:** Memeriksa status global `cod_enabled_global`, aturan event `allow_cod`, status `is_cod_blocked` user, verifikasi email & telepon, serta batas nominal maksimum (`cod_max_amount`).

---

## Struktur Direktori

```text
war-commerce/
├── backend/                  # Laravel REST API (/api/v1) + Queue Worker + Tests
├── frontend/                 # Next.js App Router (Storefront + Admin + Owner UI)
├── docker/                   # Konfigurasi Docker (PHP-FPM, Nginx, Next.js)
├── docs/                     # Dokumen PM, Scope Klien, Arsitektur, & Kontrak API
│   ├── 01-PRD-AND-SOW-KLIEN.md
│   ├── 02-ARCHITECTURE-AND-WAR.md
│   └── 03-API-SPECIFICATION.md
├── tests/load/               # k6 load test script untuk simulasi 200+ concurrent war
├── docker-compose.yml        # Stack Development (Postgres, Redis, API, Queue, Web, Mailpit)
├── docker-compose.prod.yml   # Stack Production VPS
└── Makefile                  # Shortcut command dev, migrate, test, & load test
```

---

## Quick Start (Docker)

1. Salin environment root & backend:
   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```
2. Jalankan seluruh layanan:
   ```bash
   docker compose up -d --build
   ```
3. Jalankan migrasi & data seed awal (Owner, Admin, User demo, Produk, War Event):
   ```bash
   docker compose exec backend php artisan key:generate
   docker compose exec backend php artisan migrate --seed
   docker compose exec backend php artisan storage:link
   ```
   > `storage:link` wajib agar gambar produk hasil upload admin (`storage/app/public/products`) bisa diakses publik lewat `/storage/...`. Pada stack production (`docker-compose.prod.yml`) symlink dibuat saat build image dan file upload disimpan di volume `wardrop-storage` yang juga di-mount ke nginx.
4. Akses aplikasi:
   - **Frontend Web (User / Admin / Owner):** `http://localhost:3000`
   - **Backend API:** `http://localhost:8000/api/v1`
   - **Mailpit (Cek Email OTP Lokal):** `http://localhost:8025`

### Akun Demo Seeder (Local Only)
- **Owner:** `owner@wardrop.test` / `Password123!`
- **Admin:** `admin@wardrop.test` / `Password123!`
- **User:** `buyer@wardrop.test` / `Password123!`
