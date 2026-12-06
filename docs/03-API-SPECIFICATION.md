# Spesifikasi REST API (`/api/v1`)

Seluruh respons menggunakan format JSON konsisten:
```json
{
  "success": true,
  "message": "...",
  "data": {},
  "meta": {
    "server_time": "2026-12-04T05:00:00.000Z"
  }
}
```

---

## 1. Autentikasi & Profil (`/auth`, `/me`, `/addresses`)

| Method | Endpoint | Auth | Deskripsi |
| :--- | :--- | :---: | :--- |
| `POST` | `/auth/register` | Public | Daftar user baru + kirim OTP 6-digit ke email |
| `POST` | `/auth/verify-otp` | Public | Verifikasi OTP registrasi & terbitkan pasangan token login |
| `POST` | `/auth/resend-otp` | Public | Kirim ulang OTP (cooldown 60 detik) |
| `POST` | `/auth/login` | Public | Login (rate limit) → kembalikan pasangan token (access 60 menit + refresh 30 hari) + user |
| `POST` | `/auth/refresh` | Refresh token | Tukar refresh token dengan pasangan token baru (rotasi; pemakaian ulang token lama mencabut semua token) |
| `POST` | `/auth/forgot-password` | Public | Kirim OTP reset password ke email |
| `POST` | `/auth/reset-password` | Public | Reset password pakai email + OTP + password baru |
| `POST` | `/auth/logout` | Bearer | Cabut pasangan token sesi saat ini (access + refresh) |
| `POST` | `/auth/logout-all` | Bearer | Cabut seluruh token user di semua perangkat |
| `GET` | `/me` | Bearer | Ambil data user & role saat ini |
| `PUT` | `/me` | Bearer | Perbarui nama & nomor telepon |
| `PUT` | `/me/password` | Bearer | Ganti password dengan verifikasi password lama |
| `GET/POST` | `/addresses` | Bearer | Daftar & tambah alamat pengiriman |
| `PUT/DELETE` | `/addresses/{id}` | Bearer | Ubah & hapus alamat pengiriman |

---

## 2. Storefront, War Events, Keranjang & Checkout (User)

| Method | Endpoint | Auth | Deskripsi |
| :--- | :--- | :---: | :--- |
| `GET` | `/products` | Public | Katalog produk reguler (filter, search, pagination) |
| `GET` | `/products/{slug}` | Public | Detail produk & daftar varian |
| `GET` | `/war-events` | Public | Daftar event war aktif & terjadwal + `server_time` |
| `GET` | `/war-events/{slug}` | Public | Detail event war, daftar item kuota war & `server_time` |
| `GET` | `/cart` | Bearer | Isi keranjang user + validasi stok & subtotal |
| `POST` | `/cart/items` | Bearer | Tambah varian reguler atau item war ke keranjang |
| `PATCH` | `/cart/items/{id}` | Bearer | Ubah jumlah item di keranjang |
| `DELETE` | `/cart/items/{id}` | Bearer | Hapus item dari keranjang |
| `DELETE` | `/cart` | Bearer | Kosongkan keranjang |
| `POST` | `/shipping/rates` | Bearer | Hitung opsi kurir & ongkir berdasarkan alamat + berat |
| `POST` | `/checkout` | Bearer | **Atomic War/Regular Checkout** (header `Idempotency-Key` didukung) |
| `GET` | `/orders` | Bearer | Riwayat pesanan milik user |
| `GET` | `/orders/{orderNumber}` | Bearer | Detail pesanan, instruksi QRIS/VA, & resi |
| `POST` | `/orders/{orderNumber}/simulate-pay` | Bearer | Khusus `APP_ENV=local` / driver `mock`: simulasi webhook bayar lunas |

---

## 3. Payment Webhook

| Method | Endpoint | Auth | Deskripsi |
| :--- | :--- | :---: | :--- |
| `POST` | `/webhooks/midtrans` | Signature SHA-512 | Webhook callback Midtrans (`settlement`, `pending`, `expire`, `cancel`) |

---

## 4. Panel Operasional Admin (`/admin/*`) — Role: `admin`, `owner`

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET/POST` | `/admin/products` | Daftar & buat produk beserta variannya |
| `GET/PUT/DELETE` | `/admin/products/{id}` | Detail, update stok/harga (tercatat di Audit Log), & hapus produk |
| `GET/POST` | `/admin/war-events` | Daftar & buat event war + item alokasi stok war |
| `GET/PUT/DELETE` | `/admin/war-events/{id}` | Update jadwal/kuota war & sinkronisasi stok Redis |
| `POST` | `/admin/war-events/{id}/sync-redis` | Sinkronisasi manual counter Redis dengan database |
| `GET` | `/admin/orders` | Daftar pesanan (filter status, metode bayar, event war) |
| `PATCH` | `/admin/orders/{id}/status` | Update status pesanan (validasi state machine) |
| `POST` | `/admin/orders/{id}/ship` | Input kurir & nomor resi (`tracking_number`) |
| `GET` | `/admin/users` | Daftar customer + status blokir COD |
| `PATCH` | `/admin/users/{id}/cod-block` | Blokir atau buka kembali fitur COD untuk user tertentu |

---

## 5. Panel Eksekutif Owner (`/owner/*`) — Role: `owner` Only

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/owner/analytics` | Ringkasan GMV, omzet lunas, konversi, performa metode bayar & per event war |
| `GET/POST` | `/owner/admins` | Daftar & buat akun staf `admin` baru |
| `PATCH` | `/owner/admins/{id}/toggle-active` | Aktifkan / nonaktifkan akun `admin` |
| `GET` | `/owner/audit-logs` | Histori lengkap perubahan sensitif oleh Admin/Owner |
| `GET/PUT` | `/owner/settings` | Baca & ubah konfigurasi toko (timeout bayar, aturan COD, fee) |
