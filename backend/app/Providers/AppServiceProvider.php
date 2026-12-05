<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // Two buckets: per ip|email (protects one account) AND per ip
        // (a single source rotating through many emails must not get a
        // fresh budget for every address it tries).
        RateLimiter::for('auth', function (Request $request): array {
            return [
                Limit::perMinute(10)->by($request->ip().'|'.strtolower((string) $request->input('email', ''))),
                Limit::perMinute(30)->by($request->ip()),
            ];
        });

        RateLimiter::for('otp', function (Request $request): array {
            return [
                Limit::perMinute(5)->by($request->ip().'|'.strtolower((string) $request->input('email', ''))),
                Limit::perMinute(20)->by($request->ip()),
            ];
        });

        RateLimiter::for('checkout', function (Request $request): Limit {
            return Limit::perMinute(20)->by((string) ($request->user()?->id ?: $request->ip()));
        });
    }
}
