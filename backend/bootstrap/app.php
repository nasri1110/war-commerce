<?php

use App\Exceptions\ApiException;
use App\Http\Middleware\EnsureApiAccessToken;
use App\Http\Middleware\EnsureUserHasRole;
use App\Http\Middleware\EnsureUserIsVerifiedAndActive;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'role' => EnsureUserHasRole::class,
            'verified.active' => EnsureUserIsVerifiedAndActive::class,
            'token.access' => EnsureApiAccessToken::class,
        ]);

        // Aplikasi ini API-only (tidak ada route 'login' web). Tanpa ini,
        // request tamu ke endpoint terproteksi tanpa header JSON membuat
        // middleware Authenticate melempar RouteNotFoundException (500 +
        // stack trace) saat mencoba redirect ke route login.
        $middleware->redirectGuestsTo(
            fn (Request $request) => $request->is('api/*') ? null : '/',
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        $exceptions->render(function (ApiException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => $e->errorCode,
                    'message' => $e->getMessage(),
                    'errors' => $e->errors,
                    'meta' => ['server_time' => now()->toISOString()],
                ], $e->status);
            }

            return null;
        });

        $exceptions->render(function (ValidationException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => 'VALIDATION_ERROR',
                    'message' => $e->getMessage(),
                    'errors' => $e->errors(),
                    'meta' => ['server_time' => now()->toISOString()],
                ], 422);
            }

            return null;
        });

        $exceptions->render(function (AuthenticationException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => 'UNAUTHENTICATED',
                    'message' => 'Silakan login terlebih dahulu.',
                    'meta' => ['server_time' => now()->toISOString()],
                ], 401);
            }

            return null;
        });

        $exceptions->render(function (AuthorizationException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => 'FORBIDDEN',
                    'message' => $e->getMessage() ?: 'Anda tidak memiliki akses ke resource ini.',
                    'meta' => ['server_time' => now()->toISOString()],
                ], 403);
            }

            return null;
        });

        $exceptions->render(function (ModelNotFoundException|NotFoundHttpException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => 'NOT_FOUND',
                    'message' => 'Data atau endpoint tidak ditemukan.',
                    'meta' => ['server_time' => now()->toISOString()],
                ], 404);
            }

            return null;
        });

        $exceptions->render(function (ThrottleRequestsException $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error_code' => 'RATE_LIMITED',
                    'message' => 'Terlalu banyak permintaan. Coba beberapa saat lagi.',
                    'meta' => ['server_time' => now()->toISOString()],
                ], 429);
            }

            return null;
        });
    })->create();
