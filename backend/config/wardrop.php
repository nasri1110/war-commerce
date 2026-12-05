<?php

return [
    // Base URL frontend untuk tautan di email notifikasi (APP_URL adalah
    // URL API/backend, bukan halaman yang dibuka pembeli).
    'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),

    'payment_driver' => env('PAYMENT_DRIVER', 'mock'), // 'mock' | 'midtrans'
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

    'supported_va_banks' => ['bca', 'bni', 'bri', 'mandiri', 'permata'],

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
    ],
];
