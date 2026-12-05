<?php

return [
    // Base URL frontend untuk tautan di email notifikasi (APP_URL adalah
    // URL API/backend, bukan halaman yang dibuka pembeli).
    'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),

    'payment_driver' => env('PAYMENT_DRIVER', 'mock'), // 'mock' | 'midtrans'

    // Simulasi kegagalan refund pada MockPaymentGateway (untuk QA/test
    // jalur refund_status=failed + retry admin). Hanya berpengaruh saat
    // payment_driver=mock; tidak pernah aktif di driver midtrans.
    'mock_refund_should_fail' => (bool) env('MOCK_REFUND_SHOULD_FAIL', false),
    'redis_stock_gate' => (bool) env('WARDROP_REDIS_STOCK_GATE', true),

    // Payment simulation (simulate-pay endpoint) is OFF unless explicitly enabled
    // AND the app runs in local/testing. Never enable this in production.
    'allow_payment_simulation' => (bool) env('ALLOW_PAYMENT_SIMULATION', false),

    'midtrans' => [
        'server_key' => env('MIDTRANS_SERVER_KEY', ''),
        'client_key' => env('MIDTRANS_CLIENT_KEY', ''),
        'is_production' => (bool) env('MIDTRANS_IS_PRODUCTION', false),
        'api_url' => env('MIDTRANS_IS_PRODUCTION', false)
            ? 'https://api.midtrans.com/v2'
            : 'https://api.sandbox.midtrans.com/v2',
    ],

    'otp' => [
        'expires_minutes' => (int) env('OTP_EXPIRES_MINUTES', 10),
        'resend_cooldown_seconds' => (int) env('OTP_RESEND_COOLDOWN_SECONDS', 60),
        'max_attempts' => (int) env('OTP_MAX_ATTEMPTS', 5),
    ],

    // Pengirim OTP verifikasi nomor HP. Driver 'log' (default dev) hanya
    // menulis kode ke log aplikasi; driver 'http' POST ke gateway SMS/WA
    // generik. Token gateway hanya lewat env server, jangan commit.
    'phone_otp' => [
        'driver' => env('PHONE_OTP_DRIVER', 'log'), // 'log' | 'http'
        'http_url' => env('PHONE_OTP_HTTP_URL', ''),
        'http_token' => env('PHONE_OTP_HTTP_TOKEN', ''),
        'http_timeout_seconds' => (int) env('PHONE_OTP_HTTP_TIMEOUT_SECONDS', 10),
    ],

    'supported_va_banks' => ['bca', 'bni', 'bri', 'mandiri', 'permata'],

    // Anti-bot Cloudflare Turnstile pada checkout war. Secret kosong =
    // fitur nonaktif (mode dev, checkout berjalan normal). Secret terisi =
    // token Turnstile wajib valid; API siteverify tidak terjangkau =
    // checkout ditolak 503 CAPTCHA_UNAVAILABLE (fail-closed).
    'turnstile' => [
        'secret_key' => env('TURNSTILE_SECRET_KEY', ''),
        'siteverify_url' => env('TURNSTILE_SITEVERIFY_URL', 'https://challenges.cloudflare.com/turnstile/v0/siteverify'),
        'timeout_seconds' => (int) env('TURNSTILE_TIMEOUT_SECONDS', 5),
    ],

    // Rate limit checkout lapis per-IP (di samping 20/menit per user).
    // 0 = lapis IP dimatikan (mis. untuk load test dari satu IP).
    'checkout_ip_per_minute' => (int) env('WARDROP_CHECKOUT_IP_PER_MINUTE', 60),

    // Mode rilis "Persetujuan Admin" (checkout_mode = approval):
    // - Batas jumlah order pending_approval per item war agar antrean tidak
    //   meledak; checkout berikutnya ditolak 422 APPROVAL_QUEUE_FULL.
    // - Batas waktu bayar setelah admin approve, per metode. Dipakai bila
    //   admin tidak mengatur payment_timeout_minutes event secara khusus
    //   (nilai schema default 15 dianggap "tidak diatur").
    'approval_queue_max' => (int) env('WARDROP_APPROVAL_QUEUE_MAX', 50),
    'approval_payment_timeout_minutes' => [
        'qris' => (int) env('WARDROP_APPROVAL_TIMEOUT_QRIS', 10),
        'va' => (int) env('WARDROP_APPROVAL_TIMEOUT_VA', 15),
        // Transfer manual butuh waktu transfer + unggah bukti +
        // konfirmasi admin, jadi defaultnya jauh lebih longgar.
        'manual_transfer' => (int) env('WARDROP_APPROVAL_TIMEOUT_MANUAL', 120),
    ],
];
