import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

/**
 * Simulasi War Checkout untuk 200 Concurrent Users
 * Jalankan:
 *   BASE_URL=http://localhost:8000/api/v1 WAR_EVENT_SLUG=sneakers-drop-vol-1 k6 run tests/load/war-checkout.js
 */
export const options = {
  scenarios: {
    war_burst: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '5s', target: 50 },
        { duration: '10s', target: 200 },
        { duration: '15s', target: 200 },
        { duration: '5s', target: 0 },
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.05'], // 409 Conflict / 429 Lock dihitung valid oleh expectedStatuses di bawah
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000/api/v1';
const WAR_SLUG = __ENV.WAR_EVENT_SLUG || 'midnight-drop-vol-1';

const checkoutSuccess = new Counter('war_checkout_success');
const checkoutSoldOut = new Counter('war_checkout_sold_out');
const checkoutRateLimited = new Counter('war_checkout_rate_limited');

export function setup() {
  const res = http.get(`${BASE_URL}/war-events/${WAR_SLUG}`);
  check(res, { 'war event accessible': (r) => r.status === 200 });

  const body = res.json();
  const firstItem = body?.data?.items?.[0];

  // Login user demo untuk smoke test concurrency (pada pengujian penuh gunakan array token per VU)
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: __ENV.TEST_EMAIL || 'buyer@wardrop.test',
      password: __ENV.TEST_PASSWORD || 'Password123!',
    }),
    { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } }
  );

  return {
    warItemId: firstItem?.id || 1,
    variantId: firstItem?.product_variant?.id || 1,
    token: loginRes.json('data.token') || '',
  };
}

export default function (data) {
  // 1. User melihat halaman war (endpoint harus sangat cepat berkat Redis cache)
  const eventRes = http.get(`${BASE_URL}/war-events/${WAR_SLUG}`, {
    headers: { Accept: 'application/json' },
  });
  check(eventRes, {
    'event loaded 200': (r) => r.status === 200,
    'contains server_time': (r) => Boolean(r.json('meta.server_time')),
  });

  if (!data.token) {
    sleep(0.5);
    return;
  }

  const authHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${data.token}`,
    'Idempotency-Key': `k6-${__VU}-${__ITER}-${Date.now()}`,
  };

  // 2. Simulasi tambah ke keranjang + checkout cepat
  http.post(
    `${BASE_URL}/cart/items`,
    JSON.stringify({
      product_variant_id: data.variantId,
      war_event_item_id: data.warItemId,
      qty: 1,
    }),
    { headers: authHeaders }
  );

  const checkoutRes = http.post(
    `${BASE_URL}/checkout`,
    JSON.stringify({
      address_id: 1,
      payment_method: 'qris',
      courier_code: 'jne',
      courier_service: 'REG',
    }),
    {
      headers: authHeaders,
      responseCallback: http.expectedStatuses(200, 201, 409, 422, 429),
    }
  );

  if (checkoutRes.status === 201 || checkoutRes.status === 200) {
    checkoutSuccess.add(1);
  } else if (checkoutRes.status === 409) {
    checkoutSoldOut.add(1);
  } else if (checkoutRes.status === 429) {
    checkoutRateLimited.add(1);
  }

  sleep(0.5);
}
