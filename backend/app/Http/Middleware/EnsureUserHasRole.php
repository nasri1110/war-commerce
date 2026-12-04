<?php

namespace App\Http\Middleware;

use App\Enums\UserRole;
use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserHasRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();
        if (! $user) {
            throw new ApiException('Unauthenticated.', 'UNAUTHENTICATED', 401);
        }

        if (! $user->is_active) {
            throw new ApiException('Akun Anda telah dinonaktifkan.', 'ACCOUNT_INACTIVE', 403);
        }

        $allowedRoles = array_map(
            static fn (string $role): UserRole => UserRole::from(trim($role)),
            $roles,
        );

        if (! $user->hasRole(...$allowedRoles)) {
            throw new ApiException(
                'Anda tidak memiliki izin role untuk mengakses endpoint ini.',
                'FORBIDDEN_ROLE',
                403,
            );
        }

        return $next($request);
    }
}
