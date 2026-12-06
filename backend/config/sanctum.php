<?php

use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Laravel\Sanctum\Http\Middleware\AuthenticateSession;
use Laravel\Sanctum\Sanctum;

return [

    /*
    |--------------------------------------------------------------------------
    | Stateful Domains
    |--------------------------------------------------------------------------
    |
    | Requests from the following domains / hosts will receive stateful API
    | authentication cookies. Typically, these should include your local
    | and production domains which access your API via a frontend SPA.
    |
    */

    'stateful' => explode(',', env('SANCTUM_STATEFUL_DOMAINS', sprintf(
        '%s%s',
        'localhost,localhost:3000,127.0.0.1,127.0.0.1:8000,::1',
        Sanctum::currentApplicationUrlWithPort(),
        // Sanctum::currentRequestHost(),
    ))),

    /*
    |--------------------------------------------------------------------------
    | Sanctum Guards
    |--------------------------------------------------------------------------
    |
    | This array contains the authentication guards that will be checked when
    | Sanctum is trying to authenticate a request. If none of these guards
    | are able to authenticate the request, Sanctum will use the bearer
    | token that's present on an incoming request for authentication.
    |
    */

    'guard' => ['web'],

    /*
    |--------------------------------------------------------------------------
    | Expiration Minutes
    |--------------------------------------------------------------------------
    |
    | This value controls the number of minutes until an issued token will be
    | considered expired. This will override any values set in the token's
    | "expires_at" attribute, but first-party sessions are not affected.
    |
    */

    // Pola enterprise: access token berumur pendek + refresh token
    // berumur lebih panjang yang dirotasi setiap dipakai (lihat
    // App\Services\TokenService). Masa berlaku per token ditegakkan
    // lewat kolom expires_at; nilai 'expiration' di bawah berperan
    // sebagai batas global sejak token dibuat — disamakan dengan masa
    // berlaku refresh token agar token lama tanpa expires_at tetap
    // mati paling lambat 30 hari setelah dibuat. Env lama
    // SANCTUM_TOKEN_EXPIRATION_MINUTES masih dihormati sebagai
    // fallback untuk masa berlaku refresh token.
    'expiration' => (int) env('SANCTUM_REFRESH_TOKEN_EXPIRATION_MINUTES', env('SANCTUM_TOKEN_EXPIRATION_MINUTES', 43200)),

    // Masa berlaku access token (menit). Default 60 menit — cukup
    // panjang agar alur war/checkout tidak terganggu, cukup pendek
    // agar token bocor dari localStorage cepat mati.
    'access_token_expiration' => (int) env('SANCTUM_ACCESS_TOKEN_EXPIRATION_MINUTES', 60),

    // Masa berlaku refresh token (menit). Default 43200 = 30 hari.
    'refresh_token_expiration' => (int) env('SANCTUM_REFRESH_TOKEN_EXPIRATION_MINUTES', env('SANCTUM_TOKEN_EXPIRATION_MINUTES', 43200)),

    /*
    |--------------------------------------------------------------------------
    | Token Prefix
    |--------------------------------------------------------------------------
    |
    | Sanctum can prefix new tokens in order to take advantage of numerous
    | security scanning initiatives maintained by open source platforms
    | that notify developers if they commit tokens into repositories.
    |
    | See: https://docs.github.com/en/code-security/secret-scanning/about-secret-scanning
    |
    */

    'token_prefix' => env('SANCTUM_TOKEN_PREFIX', ''),

    /*
    |--------------------------------------------------------------------------
    | Sanctum Middleware
    |--------------------------------------------------------------------------
    |
    | When authenticating your first-party SPA with Sanctum you may need to
    | customize some of the middleware Sanctum uses while processing the
    | request. You may change the middleware listed below as required.
    |
    */

    'middleware' => [
        'authenticate_session' => AuthenticateSession::class,
        'encrypt_cookies' => EncryptCookies::class,
        'validate_csrf_token' => ValidateCsrfToken::class,
    ],

];
