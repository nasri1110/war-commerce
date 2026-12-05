<?php

namespace App\Providers;

use App\Services\PhoneOtp\HttpPhoneOtpSender;
use App\Services\PhoneOtp\LogPhoneOtpSender;
use App\Services\PhoneOtp\PhoneOtpSender;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Driver pengirim OTP nomor HP dipilih lewat env PHONE_OTP_DRIVER.
        $this->app->bind(PhoneOtpSender::class, function (): PhoneOtpSender {
            return match ((string) config('wardrop.phone_otp.driver', 'log')) {
                'http' => new HttpPhoneOtpSender,
                default => new LogPhoneOtpSender,
            };
        });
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

        // OTP nomor HP: endpoint terautentikasi, jadi bucket utama per user
        // (bukan email input yang tidak ada di request ini) + bucket per IP
        // sebagai lapis kedua, mengikuti pola limiter 'otp'.
        RateLimiter::for('phone-otp', function (Request $request): array {
            return [
                Limit::perMinute(5)->by('user:'.($request->user()?->id ?: $request->ip())),
                Limit::perMinute(20)->by($request->ip()),
            ];
        });

        // Dua lapis: per user (satu akun tidak bisa spam checkout) DAN per
        // IP (satu sumber yang berganti-ganti akun tidak dapat jatah baru
        // per akun). Lapis IP bisa dimatikan via config (0) untuk load test.
        RateLimiter::for('checkout', function (Request $request): array {
            $limits = [
                Limit::perMinute(20)->by((string) ($request->user()?->id ?: $request->ip())),
            ];

            $ipPerMinute = (int) config('wardrop.checkout_ip_per_minute', 60);
            if ($ipPerMinute > 0) {
                $limits[] = Limit::perMinute($ipPerMinute)->by('ip:'.$request->ip());
            }

            return $limits;
        });
    }
}
