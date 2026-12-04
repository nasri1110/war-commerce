# PRD & Scope of Work (SoW) — Platform E-Commerce War (`WarDrop`)

> **Dokumen Acuan Project Manager & Klien**  
> Digunakan untuk mengunci *scope*, batasan fitur antar-role, tanggung jawab pihak ketiga, serta estimasi biaya & *timeline* sebelum eksekusi atau serah terima.

---

## 1. Ringkasan Proyek & Target Skala
- **Model Bisnis:** Web App E-Commerce (Mobile-First) dengan sistem **War / Flash-Drop** (rebutan stok terbatas di waktu yang ditentukan) + dukungan katalog reguler.
- **Target Kapasitas:**
  - **1.000+ user terdaftar**
  - **100 – 200+ pengguna mengklik secara bersamaan (*concurrent*)** pada detik dimulainya sesi *War* (dengan *headroom* sistem hingga ±500 *concurrent*).
- **Arsitektur:** Decoupled **Laravel REST API** (`/api/v1`) + **Next.js Custom Web App** (tanpa panel template kaku/Filament).

---

## 2. Matriks Fitur & Hak Akses per Role

| Modul / Fitur | User (Pembeli) | Admin (Operasional) | Owner (Eksekutif) |
| :--- | :---: | :---: | :---: |
| Registrasi, Verifikasi Email OTP, Login, Lupa Password OTP | ✅ | ✅ | ✅ |
| Profil & Buku Alamat Multi-Alamat | ✅ | ✅ | ✅ |
| Lihat Katalog Reguler & Countdown War (Sync Jam Server) | ✅ | ✅ | ✅ |
| Keranjang Belanja (*Cart*) & Validasi Limit Kuota War | ✅ | ❌ | ❌ |
| Checkout (QRIS / Bank VA / COD ber-guardrail) | ✅ | ❌ | ❌ |
| Halaman Bayar Live & Lacak Status/Resi Pesanan | ✅ | ✅ | ✅ |
| CRUD Produk, Varian, Harga, Berat & Stok Reguler | ❌ | ✅ | ✅ |
| Manajemen *War Event* (Jadwal, Kuota War, Limit/User, Toggle COD) | ❌ | ✅ | ✅ |
| Manajemen Pesanan (Proses Packing, Input Resi, Update Status) | ❌ | ✅ | ✅ |
| Blokir / Buka Akses COD User Bermasalah (*Hit-and-Run*) | ❌ | ✅ | ✅ |
| Dashboard Analitik Omzet, Konversi War, Breakdown QRIS/VA/COD | ❌ | ❌ | ✅ |
| Manajemen Akun Admin (Tambah / Nonaktifkan Staf) | ❌ | ❌ | ✅ |
| Audit Log Aktivitas Sensitif (*Immutable*) | ❌ | ❌ | ✅ |
| Pengaturan Global Toko (Timeout Bayar, Aturan & Limit COD, Biaya Layanan) | ❌ | ❌ | ✅ |

---

## 3. Aturan Bisnis Pembayaran & Pengamanan (Guardrails)

### A. QRIS & Bank Transfer (Virtual Account)
- Terintegrasi **Payment Gateway** (Midtrans Core API: QRIS + BCA/BRI/BNI/Mandiri/Permata VA).
- **Timer Ketat War:** Batas waktu pembayaran produk *war* adalah **15 menit** (dapat diatur Owner di *Store Settings*).
- Jika lewat batas waktu belum terbayar, *worker* otomatis mengubah status menjadi `expired` dan **mengembalikan stok ke pool** agar dapat dibeli user lain.
- Status pembayaran diperbarui otomatis secara *real-time* melalui **Webhook** terverifikasi signature SHA-512.

### B. COD (Cash on Delivery)
Untuk melindungi klien dari order fiktif atau penimbunan stok saat *war*, COD dilindungi 4 lapisan:
1. **Saklar Global & Per-Event:** Owner dapat mematikan COD saat sesi *war* secara global; Admin juga bisa mengatur `allow_cod` per event *war*.
2. **Akun Terverifikasi:** Hanya akun yang telah memverifikasi email OTP & nomor HP valid yang dapat memilih COD.
3. **Batas Nominal Maksimum:** Transaksi COD di atas batas nominal (misal `Rp 500.000`) otomatis ditolak oleh server.
4. **Auto/Manual Blacklist COD:** Admin dapat menandai `is_cod_blocked = true` bagi pembeli yang pernah menolak paket COD tanpa alasan jelas.

---

## 4. Checklist Ketergantungan Klien (Wajib Disiapkan Minggu ke-1)
Agar jadwal rilis tidak terhambat, akun layanan eksternal berikut **didaftarkan atas nama/email klien** dan biayanya merupakan biaya operasional langsung klien:
1. **Domain & Akun Cloudflare** (DNS + CDN + SSL + Turnstile anti-bot).
2. **VPS Server** (rekomendasi minimal **4 vCPU / 8 GB RAM**, region Jakarta/Singapore).
3. **Akun Payment Gateway (Midtrans / Xendit / Duitku / Tripay)** — pengajuan KYC (KTP/NPWP/Legalitas) wajib dimulai di **Minggu 1** karena verifikasi butuh 3–7 hari kerja.
4. **Akun Email Transaksional SMTP** (Resend / Brevo / Mailgun) untuk pengiriman kode OTP & invoice.
5. **Akun Ekspedisi / Aggregator (Biteship / RajaOngkir)** *(jika ingin hitung ongkir dinamis per kecamatan & pickup resi otomatis)*.

---

## 5. Batasan Anti-Scope-Creep (Di Luar Scope Standar)
Item berikut disepakati sebagai **Fase 2 / Add-On** terpisah (tidak termasuk dalam scope awal):
- Aplikasi mobile native (Android/iOS di Play Store/App Store).
- Integrasi WhatsApp OTP berbayar resmi Meta / Wablas (fase awal menggunakan Email OTP agar hemat biaya bulanan).
- Multi-gudang (*multi-warehouse*) & multi-vendor/marketplace pihak ketiga.
- Program afiliasi/reseller bertingkat (*MLM/komisi*).

---

## 6. Struktur Milestone & Estimasi Pengerjaan (Solo Developer: 6 – 8 Minggu)

| Fase | Durasi | Deliverable Utama | Termin Pembayaran (Saran) |
| :--- | :---: | :--- | :---: |
| **Fase 1: Discovery & Setup** | Minggu 1 | Finalisasi PRD, Skema DB, Setup Repo & Docker, Pengajuan KYC PG | **30% DP (Kickoff)** |
| **Fase 2: Core Auth & Katalog** | Minggu 2–3 | Sistem Auth Lengkap (OTP, RBAC), CRUD Produk/Varian, Panel Admin & Owner | — |
| **Fase 3: Engine War & Payment** | Minggu 4–5 | Keranjang, Atomic War Checkout, Midtrans QRIS/VA, COD Guardrail, Worker Auto-Expire | **40% (Staging Ready)** |
| **Fase 4: Hardening & Go-Live** | Minggu 6–7 | **Load Test 200+ concurrent (`k6`)**, UAT bersama klien, Deploy Production & Handover | **30% (Serah Terima)** |

*(Saran garansi pasca-rilis: **14 – 30 hari bug-fixing warranty** khusus bug fungsi sesuai scope, tidak mencakup penambahan fitur baru).*
