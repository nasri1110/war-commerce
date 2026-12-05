import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { SharedArray } from 'k6/data';

/**
 * WarDrop — Load test WAR (burst checkout bersamaan)
 * ====================================================
 * Satu skenario untuk dua mode rilis:
 *   MODE=direct   -> checkout langsung reserve stok + charge (mock/Midtrans)
 *   MODE=approval -> checkout masuk antrean FIFO pending_approval;
 *                    fase approve (1 VU admin) menyetujui sejumlah stok
 *                    setelah burst, meniru admin memilih pemenang.
 *
 * Prasyarat: jalankan seeder loadtest dulu (membuat N buyer terverifikasi
 * + token + event loadtest-direct / loadtest-approval):
 *   php artisan loadtest:seed --users=2000 --stock=10
 *
 * Contoh:
 *   MODE=direct   VUS=500  k6 run loadtest/war-burst.js
 *   MODE=direct   VUS=2000 k6 run loadtest/war-burst.js
 *   MODE=approval VUS=500  k6 run loadtest/war-burst.js
 *   MODE=approval VUS=2000 APPROVE=0 k6 run loadtest/war-burst.js
 *
 * Setelah run, verifikasi oversell dari sisi database:
 *   php artisan loadtest:verify --mode=direct
 *
 * Catatan desain:
 * - Executor per-vu-iterations (1 iterasi/VU): semua VU menembak checkout
 *   nyaris bersamaan, meniru detik pertama war dibuka — bukan ramping
 *   santai. Inilah pola yang menguji Redis Lua gate + row lock DB.
 * - 1 VU = 1 user unik (token dari users.json). Script lama memakai 1
 *   token untuk semua VU sehingga yang teruji hanya lock per-user dan
 *   rate limit 20/menit, bukan perebutan stok antar pembeli.
 * - VUS harus <= jumlah user hasil seed; bila lebih, user dipakai ulang
 *   dan sebagian checkout akan ditolak MAX_QTY/ALREADY_IN_QUEUE.
 * - Status 409 OUT_OF_STOCK / 422 APPROVAL_QUEUE_FULL adalah hasil WAJAR
 *   saat stok habis/antrean penuh, bukan error. Yang wajib nol: 5xx.
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000/api/v1';
const MODE = (__ENV.MODE || 'direct').toLowerCase();
const VUS = parseInt(__ENV.VUS || '500', 10);
const USERS_FILE = __ENV.USERS_FILE || '../backend/storage/app/loadtest/users.json';
const PREFILL = (__ENV.PREFILL || '0') === '1';
const APPROVE = MODE === 'approval' && (__ENV.APPROVE || '1') === '1';
const APPROVE_DELAY = __ENV.APPROVE_DELAY || '30s';
const P95_MS = parseInt(__ENV.P95_MS || '3000', 10);

const seed = new SharedArray('loadtest-seed', () => [JSON.parse(open(USERS_FILE))])[0];
const users = seed.users || [];
const eventInfo = (seed.events || {})[MODE];
const adminToken = seed.admin ? seed.admin.token : '';

if (!eventInfo) {
  throw new Error(`Event mode "${MODE}" tidak ada di ${USERS_FILE}. Jalankan: php artisan loadtest:seed --mode=both`);
}
if (users.length === 0) {
  throw new Error(`Tidak ada user di ${USERS_FILE}. Jalankan: php artisan loadtest:seed --users=${VUS}`);
}

const checkoutDuration = new Trend('war_checkout_duration_ms', true);
const checkoutSuccess = new Counter('war_checkout_success');
const checkoutSoldOut = new Counter('war_checkout_sold_out');
const checkoutQueueFull = new Counter('war_checkout_queue_full');
const checkoutRateLimited = new Counter('war_checkout_rate_limited');
const checkoutOtherRejected = new Counter('war_checkout_other_rejected');
const serverErrors = new Counter('war_server_errors');
const networkErrors = new Counter('war_network_errors');
const approveSuccess = new Counter('war_approve_success');
const approveRejected = new Counter('war_approve_rejected');

const scenarios = {
  war_burst: {
    executor: 'per-vu-iterations',
    vus: VUS,
    iterations: 1,
    maxDuration: __ENV.MAX_DURATION || '5m',
    exec: 'buyerBurst',
  },
};

if (APPROVE) {
  scenarios.admin_approve = {
    executor: 'shared-iterations',
    vus: 1,
    iterations: eventInfo.allocated_stock,
    startTime: APPROVE_DELAY,
    maxDuration: '3m',
    exec: 'adminApprove',
  };
}

export const options = {
  scenarios,
  thresholds: {
    // 5xx wajib nol. 409/422/429 yang wajar tidak dihitung gagal karena
    // expectedStatuses dipasang per request di bawah.
    war_server_errors: ['count==0'],
    war_network_errors: ['count==0'],
    war_checkout_duration_ms: [`p(95)<${P95_MS}`],
    http_req_failed: ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  if (VUS > users.length) {
    console.warn(`PERINGATAN: VUS=${VUS} > user tersedia=${users.length}. Seed ulang dengan --users=${VUS} agar 1 VU = 1 user unik.`);
  }
  const res = http.get(`${BASE_URL}/war-events/${eventInfo.slug}`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'war_event_detail' },
  });
  check(res, { 'war event live dapat diakses': (r) => r.status === 200 });
  return {};
}

export function buyerBurst() {
  const user = users[(__VU - 1) % users.length];
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${user.token}`,
  };

  if (!PREFILL) {
    const cartRes = http.post(
      `${BASE_URL}/cart/items`,
      JSON.stringify({
        product_variant_id: eventInfo.variant_id,
        war_event_item_id: eventInfo.item_id,
        qty: 1,
      }),
      {
        headers,
        tags: { name: 'cart_add' },
        responseCallback: http.expectedStatuses(200, 201, 409, 422),
      },
    );
    if (cartRes.status === 0) {
      networkErrors.add(1);
      return;
    }
    if (cartRes.status >= 500) {
      serverErrors.add(1);
      return;
    }
    if (cartRes.status !== 200 && cartRes.status !== 201) {
      // Keranjang ditolak (mis. stok sudah 0 saat add) — checkout tidak
      // dilanjutkan, sama seperti pembeli asli yang berhenti di sini.
      checkoutOtherRejected.add(1);
      return;
    }
  }

  const started = Date.now();
  const res = http.post(
    `${BASE_URL}/checkout`,
    JSON.stringify({
      address_id: user.address_id,
      payment_method: 'qris',
      courier_code: 'jne',
      courier_service: 'REG',
    }),
    {
      headers: { ...headers, 'Idempotency-Key': `k6-${MODE}-${__VU}-${user.id}` },
      tags: { name: 'checkout' },
      responseCallback: http.expectedStatuses(200, 201, 409, 422, 429),
    },
  );
  checkoutDuration.add(Date.now() - started);

  if (res.status === 200 || res.status === 201) {
    checkoutSuccess.add(1);
    return;
  }
  if (res.status === 0) {
    networkErrors.add(1);
    return;
  }
  if (res.status >= 500) {
    serverErrors.add(1);
    return;
  }

  let errorCode = '';
  try {
    errorCode = res.json('error_code') || '';
  } catch (_) {
    errorCode = '';
  }

  if (res.status === 409 || errorCode === 'OUT_OF_STOCK') {
    checkoutSoldOut.add(1);
  } else if (errorCode === 'APPROVAL_QUEUE_FULL') {
    checkoutQueueFull.add(1);
  } else if (res.status === 429) {
    checkoutRateLimited.add(1);
  } else {
    checkoutOtherRejected.add(1);
  }
}

export function adminApprove() {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  const queueRes = http.get(`${BASE_URL}/admin/war-events/${eventInfo.id}/approvals?per_page=5`, {
    headers,
    tags: { name: 'admin_queue' },
  });
  if (queueRes.status >= 500) {
    serverErrors.add(1);
    return;
  }

  // Paginator dibungkus ApiResponse: item antrean ada di data.data.*
  const first = queueRes.json('data.data.0');
  if (!first) {
    return;
  }

  const res = http.post(`${BASE_URL}/admin/orders/${first.id}/approve`, '{}', {
    headers,
    tags: { name: 'admin_approve' },
    responseCallback: http.expectedStatuses(200, 422),
  });

  if (res.status === 200) {
    approveSuccess.add(1);
  } else if (res.status >= 500) {
    serverErrors.add(1);
  } else {
    approveRejected.add(1);
  }
}

export function handleSummary(data) {
  const m = data.metrics;
  const get = (name, key) => {
    const metric = m[name];
    if (!metric || !metric.values || metric.values[key] === undefined) return 0;
    return metric.values[key];
  };
  const count = (name) => get(name, 'count');
  const p95 = get('war_checkout_duration_ms', 'p(95)');
  const p50 = get('war_checkout_duration_ms', 'med');
  const max = get('war_checkout_duration_ms', 'max');

  const lines = [
    '',
    '================ RINGKASAN LOAD TEST WAR ================',
    `Mode              : ${MODE} (event ${eventInfo.slug}, stok ${eventInfo.allocated_stock})`,
    `VU (1 user/VU)    : ${VUS} dari ${users.length} user hasil seed`,
    `Checkout sukses   : ${count('war_checkout_success')}  (direct: reserve+charge; approval: masuk antrean)`,
    `Stok habis (409)  : ${count('war_checkout_sold_out')}`,
    `Antrean penuh     : ${count('war_checkout_queue_full')}`,
    `Rate limited 429  : ${count('war_checkout_rate_limited')}`,
    `Ditolak lain      : ${count('war_checkout_other_rejected')}`,
    `Server error 5xx  : ${count('war_server_errors')}  <-- WAJIB 0`,
    `Network error     : ${count('war_network_errors')}  <-- WAJIB 0 (timeout/koneksi gagal)`,
    `Approve sukses    : ${count('war_approve_success')} / ditolak ${count('war_approve_rejected')}`,
    `Latency checkout  : p50=${p50.toFixed(0)}ms p95=${p95.toFixed(0)}ms max=${max.toFixed(0)}ms`,
    `HTTP gagal (rate) : ${((get('http_req_failed', 'rate') || 0) * 100).toFixed(2)}%`,
    'Verifikasi oversell dari DB: php artisan loadtest:verify --mode=' + MODE,
    '==========================================================',
    '',
  ];

  return { stdout: lines.join('\n') };
}
