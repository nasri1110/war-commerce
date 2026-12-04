# Arsitektur Teknis & Mekanisme Anti-Overselling (`WarDrop`)

## 1. Gambaran Besar Arsitektur

```text
[User / Admin / Owner Browser]
           │ HTTPS + CDN + Anti-Bot (Cloudflare)
           ▼
   ┌───────────────────┐
   │  Next.js Web App  │  (Storefront + /admin + /owner UI)
   └─────────┬─────────┘
             │ REST JSON (/api/v1) + Sanctum Bearer/Cookie
             ▼
   ┌───────────────────┐
   │   Nginx Gateway   │  (Rate Limit Auth & Checkout)
   └─────────┬─────────┘
             │ FastCGI
             ▼
   ┌───────────────────┐      ┌─────────────────────────┐
   │  Laravel REST API │◄────►│  Redis 7 (AOF Enabled)  │
   └───┬───────────┬───┘      │ - Atomic Stock Lua Gate │
       │           │          │ - Per-User Checkout Lock│
       │           │          │ - Idempotency Cache     │
       ▼           │          │ - Delayed Job Queue     │
┌──────────────┐   │          └───────────┬─────────────┘
│PostgreSQL 16 │   │                      │
│- ACID + Lock │   │          ┌───────────▼─────────────┐
│  FOR UPDATE  │◄──┼──────────┤ Laravel Queue Worker &  │
└──────────────┘   │          │ Scheduler (Auto-Expire) │
                   │          └─────────────────────────┘
                   ▼
      [Midtrans / Payment Gateway]
         (QRIS, VA & Webhook)
```

---

## 2. Alur *Atomic War Checkout* (Anti-Overselling & Anti Double-Click)

Saat 100–200 user mengklik **"Buat Pesanan"** di detik yang sama (`T = 0`), sistem menjaga integritas stok melalui 5 tahap:

1. **Idempotency & Per-User Lock (Redis):**
   - Jika header `Idempotency-Key` dikirim dan sudah pernah sukses diproses untuk user tersebut, kembalikan respons order yang sama tanpa membuat transaksi baru.
   - Pasang `Cache::lock("checkout:user:{$user->id}", 5)` di Redis. Jika user menekan tombol bayar 5 kali dalam 1 detik, request ke-2 s.d. ke-5 langsung ditolak dengan HTTP `429 Too Many Requests`.
2. **Validasi Waktu Event & Kuota User:**
   - Cek apakah `war_event.status === 'active'` dan `start_at <= now() <= end_at`.
   - Cek hak COD bila metode bayar `cod`.
3. **Fast-Fail Redis Lua Gate:**
   - Sebelum membuka transaksi PostgreSQL, jalankan skrip Lua atomik di Redis pada key `war_stock:{war_event_item_id}`:
     - Jika sisa stok di Redis `< qty`, **langsung tolak** (`409 Conflict`) tanpa membebani PostgreSQL.
     - Jika cukup, kurangi stok Redis secara atomik.
4. **Database Transaction + Pessimistic Row Lock (`lockForUpdate()`):**
   - Di dalam `DB::transaction()`:
     - Lock baris `war_event_items` (atau `product_variants` untuk item reguler) menggunakan `->lockForUpdate()`.
     - Verifikasi ulang `remaining_stock >= qty`.
     - Hitung total kuantitas item event yang sudah dibeli user pada order dengan status selain `cancelled` & `expired`; pastikan `existing_qty + qty <= max_qty_per_user`.
     - Kurangi `remaining_stock`, buat `Order`, `OrderItem`, dan `Payment`, lalu hapus item keranjang yang di-*checkout*.
   - **Kompensasi Kegagalan:** Jika transaksi PostgreSQL atau pemanggilan API Payment Gateway gagal, blok `catch` **mengembalikan stok Redis (`INCRBY`)** agar tidak ada stok menggantung.
5. **Auto-Expire Job & Backup Scheduler:**
   - Untuk metode `qris` dan `va`, dispatch `ExpireUnpaidOrderJob::dispatch($order->id)->delay(now()->addMinutes($timeout))`.
   - Saat job berjalan (atau lewat command terjadwal `war:expire-orders` setiap 1 menit), jika status order masih `pending_payment` dan `expires_at <= now()`, sistem mengubah status menjadi `expired` di dalam transaksi DB dan **mengembalikan `remaining_stock` / `stock_regular` + sinkronisasi Redis**.

---

## 3. Sinkronisasi Jam Server (*Server-Time Offset*)

- Setiap respons endpoint war (`GET /api/v1/war-events` dan `GET /api/v1/war-events/{slug}`) menyertakan field `meta.server_time` (ISO-8601 UTC).
- Hook `useServerCountdown` di Next.js menghitung:
  `offsetMs = Date.parse(serverTime) - Date.now()`
- Seluruh *countdown* di UI dihitung memakai `Date.now() + offsetMs`, sehingga memajukan jam HP/laptop tidak dapat membypass kunci tombol *war* (dan backend tetap melakukan validasi waktu otoritatif).

---

## 4. Keamanan Payment Webhook

- Endpoint `POST /api/v1/webhooks/midtrans` bersifat publik (*server-to-server*) tetapi **wajib** memvalidasi:
  `hash('sha512', $orderId . $statusCode . $grossAmount . $serverKey) === $signatureKey`
- Penanganan status bersifat **idempoten**: jika order sudah berstatus `paid` atau `expired`, webhook duplikat tidak akan memproses ulang stok atau memicu error `500`.

---

## 5. Checklist Operasional Hari-H War (Production VPS)
- Jalankan minimal **4–8 worker queue** atau pastikan `worker` berjalan terus (`restart: always`).
- Aktifkan **OPcache** dengan `validate_timestamps=0` di mode produksi.
- Gunakan **Cloudflare CDN** di depan frontend & gambar produk agar beban gambar tidak masuk ke server aplikasi.
- Jalankan skrip **k6 load test** (`tests/load/war-checkout.js`) di environment *staging* dengan simulasi 200+ *virtual users* sebelum peluncuran resmi ke pelanggan.
