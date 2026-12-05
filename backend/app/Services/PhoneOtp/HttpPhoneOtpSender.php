<?php

namespace App\Services\PhoneOtp;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Driver gateway HTTP generik: POST JSON {phone, code, message} ke URL
 * dari env PHONE_OTP_HTTP_URL dengan header Authorization Bearer dari
 * env PHONE_OTP_HTTP_TOKEN (bila diisi). Kredensial nyata TIDAK disimpan
 * di repo — hanya lewat environment server.
 */
class HttpPhoneOtpSender implements PhoneOtpSender
{
    public function send(string $phone, string $code, int $expiresMinutes): void
    {
        $url = trim((string) config('wardrop.phone_otp.http_url', ''));
        if ($url === '') {
            throw new ApiException(
                'Layanan pengiriman OTP nomor HP belum dikonfigurasi.',
                'PHONE_OTP_NOT_CONFIGURED',
                503,
            );
        }

        $token = trim((string) config('wardrop.phone_otp.http_token', ''));
        $timeout = (int) config('wardrop.phone_otp.http_timeout_seconds', 10);

        try {
            $request = Http::timeout($timeout)->acceptJson()->asJson();
            if ($token !== '') {
                $request = $request->withToken($token);
            }

            $response = $request->post($url, [
                'phone' => $phone,
                'code' => $code,
                'message' => "Kode OTP WarDrop Anda: {$code}. Berlaku {$expiresMinutes} menit. Jangan berikan kode ini kepada siapa pun.",
            ]);
        } catch (Throwable) {
            throw new ApiException(
                'Gagal mengirim kode OTP ke nomor HP. Silakan coba lagi.',
                'PHONE_OTP_SEND_FAILED',
                502,
            );
        }

        if (! $response->successful()) {
            throw new ApiException(
                'Gagal mengirim kode OTP ke nomor HP. Silakan coba lagi.',
                'PHONE_OTP_SEND_FAILED',
                502,
            );
        }
    }
}
