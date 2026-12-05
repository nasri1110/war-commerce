# Load Test WAR WarDrop

Skenario k6 final untuk menguji perebutan stok war: stok terbatas (default
10 unit), ratusan–ribuan pembeli checkout nyaris bersamaan, untuk mode
**direct** (reserve + charge langsung) dan mode **approval** (antrean FIFO
persetujuan admin). Target yang wajib terpenuhi: **oversell = 0** dan
**error 5xx = 0**. Penolakan 409 `OUT_OF_STOCK` / 422 `APPROVAL_QUEUE_FULL`
adalah hasil wajar saat stok habis atau antrean penuh.

> Script lama `tests/load/war-checkout.js` sudah tidak dipakai: ia memakai
> 1 token untuk semua VU (yang teruji hanya lock per-user + rate limit,
> bukan perebutan stok antar pembeli), ramping pelan 200 VU, alamat
> hardcoded, dan tidak mengenal mode approval. Gunakan folder ini.

## Cara menjalankan (stack Docker — jalur produksi)

```bash
# 1. Nyalakan stack (PostgreSQL + Redis + backend + nginx).
#    Pastikan env backend: WARDROP_CHECKOUT_IP_PER_MINUTE=0 (semua VU
#    dari satu IP), TURNSTILE_SECRET_KEY kosong, PAYMENT_DRIVER=mock.
docker compose up -d --build

# 2. Seed khusus loadtest: event loadtest-direct & loadtest-approval
#    (stok 10/event) + N buyer terverifikasi + token untuk k6.
#    Idempoten: run ulang menghapus order/token loadtest lama dan
#    me-reset stok. Hanya bisa di APP_ENV=local/testing.
docker compose exec backend php artisan loadtest:seed --users=2000 --stock=10

# 3. Burst mode direct — 500 lalu 2000 VU (1 VU = 1 user unik)
MODE=direct VUS=500  k6 run loadtest/war-burst.js
docker compose exec backend php artisan loadtest:seed --users=2000 --stock=10   # reset sebelum run berikutnya
MODE=direct VUS=2000 k6 run loadtest/war-burst.js

# 4. Burst mode approval (termasuk fase admin approve sejumlah stok)
docker compose exec backend php artisan loadtest:seed --users=2000 --stock=10
MODE=approval VUS=2000 k6 run loadtest/war-burst.js

# 5. Verifikasi oversell dari sisi database (exit code gagal bila oversell)
docker compose exec backend php artisan loadtest:verify --mode=both
```

Hasil k6 yang diharapkan pada stok 10:

| Mode     | Sukses                          | Ditolak wajar                                   | Wajib 0 |
|----------|---------------------------------|-------------------------------------------------|---------|
| direct   | tepat 10 checkout               | sisanya 409 `OUT_OF_STOCK`                      | 5xx     |
| approval | tepat 50 masuk antrean (cap)    | sisanya 422 `APPROVAL_QUEUE_FULL`               | 5xx     |
| approval | tepat 10 approve (fase admin)   | approve ke-11 dst. ditolak `OUT_OF_STOCK`       | oversell|

## Opsi skenario (environment variable)

| Var             | Default | Arti                                                        |
|-----------------|---------|-------------------------------------------------------------|
| `MODE`          | direct  | `direct` atau `approval`                                    |
| `VUS`           | 500     | Jumlah VU = jumlah pembeli bersamaan (≤ user hasil seed)    |
| `BASE_URL`      | http://localhost:8000/api/v1 | URL API backend                              |
| `USERS_FILE`    | ../backend/storage/app/loadtest/users.json | File hasil `loadtest:seed` |
| `PREFILL`       | 0       | `1` bila keranjang sudah diisi seeder (`--prefill-cart=`)   |
| `APPROVE`       | 1       | Mode approval: `0` untuk burst antrean saja tanpa approve   |
| `APPROVE_DELAY` | 30s     | Jeda sebelum fase approve dimulai                           |
| `P95_MS`        | 3000    | Ambang threshold p95 latency checkout (ms)                  |

## Menjalankan tanpa Docker (SQLite + Redis lokal)

Untuk mesin tanpa Docker daemon (mis. VM agent): pasang Redis lokal,
arahkan backend ke SQLite file + Redis, lalu jalankan server multi-worker:

```bash
# .env backend: DB_CONNECTION=sqlite, CACHE_STORE=redis,
# QUEUE_CONNECTION=redis, WARDROP_REDIS_STOCK_GATE=true,
# REDIS_HOST=127.0.0.1, PAYMENT_DRIVER=mock
php artisan migrate:fresh --seed
php artisan loadtest:seed --users=2000 --stock=10
PHP_CLI_SERVER_WORKERS=8 php artisan serve --host=127.0.0.1 --port=8000
MODE=direct VUS=500 k6 run loadtest/war-burst.js
php artisan loadtest:verify --mode=direct
```

Penting — env backend selama load test:

- `WARDROP_CHECKOUT_IP_PER_MINUTE=0` — matikan lapis rate limit per-IP
  (default 60/menit). Semua VU k6 berasal dari satu IP; tanpa ini,
  checkout ke-61 dalam semenit akan ditolak 429 dan yang teruji bukan
  perebutan stok melainkan rate limiter. Lapis per-user (20/menit)
  tetap aktif dan tidak mengganggu karena 1 VU = 1 user = 1 checkout.
- `TURNSTILE_SECRET_KEY` dikosongkan — Turnstile nonaktif di mode dev;
  secret terisi akan menolak checkout tanpa token CAPTCHA (422).
- `PAYMENT_DRIVER=mock` — charge tidak memanggil Midtrans sungguhan.

Catatan kejujuran hasil non-Docker: SQLite mengunci per-tabel (bukan
row lock PostgreSQL), jadi angka latency di SQLite **tidak** mewakili
produksi PostgreSQL — yang tetap valid diuji adalah tidak adanya oversell
dan tidak adanya 5xx. Angka p95 produksi harus diambil dari stack Docker
(PostgreSQL + Redis) atau VPS staging.

## Kenapa bukan register+OTP via API?

Alur register membutuhkan OTP email dan dibatasi rate limiter auth
(10/menit per IP+email, 30/menit per IP). Membuat 2000 akun lewat API
akan lambat dan rapuh. `loadtest:seed` membuat buyer terverifikasi +
token Sanctum langsung di database — jalur yang andal dan bisa diulang.
Command ini menolak berjalan di luar environment local/testing.

## Hasil run referensi (VM agent, 2026-12-05)

Stack: PostgreSQL 16 + Redis 7 lokal, FrankenPHP (PHP 8.4, OPcache,
8 thread) — Docker daemon tidak bisa jalan di VM itu (iptables/nft
ditolak), jadi stack Docker tidak dipakai untuk angka ini. VM hanya
1,5 vCPU bersama: throughput terukur ±15–22 request/detik, sehingga
latency didominasi antrean CPU, **bukan** lock aplikasi. Angka p95
produksi tetap harus diambil di VPS/Docker. Yang valid dari run ini:
kebenaran stok (oversell) dan tidak adanya 5xx.

Stok 10/event, 1 VU = 1 user unik, payment mock:

| Skenario              | Sukses | Ditolak wajar        | 5xx | Timeout klien | p95 checkout | Oversell (DB) |
|-----------------------|--------|----------------------|-----|---------------|--------------|---------------|
| direct 100 VU         | 10     | 90 stok habis        | 0   | 0             | 6,6 dtk      | 0             |
| direct 500 VU         | 10     | 490 stok habis       | 0   | 0             | 32,5 dtk     | 0             |
| direct 2000 VU        | 10*    | 1990 stok habis*     | 0   | 2000          | 60,1 dtk     | 0             |
| direct 2000 VU prefill| 10     | 543 stok habis       | 0   | 1447          | 60,1 dtk     | 0             |
| approval 500 VU       | 50 antrean + 10 approve | 450 antrean penuh | 0 | 0      | 35,6 dtk     | 0             |
| approval 2000 VU      | 50 antrean* | 1950 antrean penuh* | 0 | 2000        | 60,3 dtk     | 0             |

\* Pada 2000 VU klien k6 timeout (60 dtk) sebelum respons tiba, tetapi
server menyelesaikan semua request: verifikasi DB sesudah antrean
server kosong menunjukkan tepat 10 order (direct) / 50 antrean
(approval). Oversell 0 di semua run.

Profil query per checkout (level service): cart 14 query, checkout
25 query (direct) / 27 query (approval), total waktu DB ±20 ms — tidak
ada N+1 atau query lambat. Satu-satunya perbaikan dari run ini:
notifikasi `AdminNewApprovalQueue` kini di-queue (`ShouldQueue`),
sebelumnya query staff + insert notifikasi berjalan sinkron di jalur
checkout approval.

## File di folder ini

- `war-burst.js` — skenario k6 (kedua mode).
- `results/` — tempat menyimpan output `--out json=...` bila diinginkan
  (diabaikan git).
