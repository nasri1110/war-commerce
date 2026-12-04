<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserIsVerifiedAndActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user) {
            throw new ApiException('Unauthenticated.', 'UNAUTHENTICATED', 401);
        }

        if ($user->exists) {
            $user->refresh();
        }

        if (! $user->is_active) {
            throw new ApiException('Akun Anda dinonaktifkan. Hubungi dukungan pelanggan.', 'ACCOUNT_INACTIVE', 403);
        }

        if ($user->email_verified_at === null) {
            throw new ApiException('Silakan verifikasi email dengan kode OTP terlebih dahulu.', 'EMAIL_NOT_VERIFIED', 403);
        }

        return $next($request);
    }
}
