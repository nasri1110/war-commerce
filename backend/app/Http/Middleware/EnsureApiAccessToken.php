<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Services\TokenService;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

/**
 * Hanya access token (ability `api:access`, termasuk token lama
 * ber-ability `*`) yang boleh mengakses API biasa. Refresh token
 * (ability `token:refresh` saja) ditolak di sini agar token berumur
 * panjang tidak bisa dipakai langsung mengakses data — refresh token
 * hanya sah di POST /auth/refresh.
 *
 * Autentikasi sesi (TransientToken, mis. actingAs di test) tidak
 * diperiksa karena bukan personal access token.
 */
class EnsureApiAccessToken
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->user()?->currentAccessToken();

        if ($token instanceof PersonalAccessToken && ! $token->can(TokenService::ACCESS_ABILITY)) {
            throw new ApiException(
                'Token ini tidak dapat digunakan untuk mengakses API. Gunakan access token.',
                'TOKEN_ABILITY_MISMATCH',
                403,
            );
        }

        return $next($request);
    }
}
