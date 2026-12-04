<?php

return [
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
];
