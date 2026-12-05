<?php

namespace App\Services\PhoneOtp;

use Illuminate\Support\Facades\Log;

/**
 * Driver dev: kode OTP hanya ditulis ke log aplikasi, TIDAK dikirim ke
 * mana pun. Dipakai selama belum ada gateway SMS/WA nyata agar alur
 * verifikasi HP tetap bisa diuji end-to-end di lokal.
 */
class LogPhoneOtpSender implements PhoneOtpSender
{
    public function send(string $phone, string $code, int $expiresMinutes): void
    {
        Log::info('[PhoneOTP:log] Kode OTP verifikasi nomor HP (driver log, tidak terkirim).', [
            'phone' => $phone,
            'code' => $code,
            'expires_minutes' => $expiresMinutes,
        ]);
    }
}
