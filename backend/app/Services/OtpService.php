<?php

namespace App\Services;

use App\Enums\OtpType;
use App\Exceptions\ApiException;
use App\Mail\OtpMail;
use App\Models\OtpCode;
use App\Models\User;
use App\Services\PhoneOtp\PhoneOtpSender;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class OtpService
{
    public function __construct(private readonly PhoneOtpSender $phoneSender) {}
    public function send(User $user, OtpType $type): void
    {
        $cooldown = (int) config('wardrop.otp.resend_cooldown_seconds', 60);
        $latest = OtpCode::query()
            ->where('email', $user->email)
            ->where('type', $type)
            ->latest('id')
            ->first();

        if ($latest && $latest->created_at->gt(now()->subSeconds($cooldown))) {
            $waitSeconds = (int) ceil($cooldown - $latest->created_at->diffInSeconds(now()));
            throw new ApiException(
                "Tunggu {$waitSeconds} detik sebelum meminta kode OTP baru.",
                'OTP_COOLDOWN',
                429,
            );
        }

        // Invalidate previous unused OTPs of the same type
        OtpCode::query()
            ->where('email', $user->email)
            ->where('type', $type)
            ->whereNull('used_at')
            ->update(['used_at' => now()]);

        $plainCode = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $expiresMinutes = (int) config('wardrop.otp.expires_minutes', 10);

        OtpCode::create([
            'user_id' => $user->id,
            'email' => $user->email,
            'type' => $type,
            'code_hash' => Hash::make($plainCode),
            'attempts' => 0,
            'expires_at' => now()->addMinutes($expiresMinutes),
        ]);

        Mail::to($user->email)->send(new OtpMail(
            code: $plainCode,
            type: $type,
            expiresMinutes: $expiresMinutes,
            recipientName: $user->name,
        ));
    }

    public function verify(string $email, OtpType $type, string $code): OtpCode
    {
        // Lock the OTP row for the whole check-and-increment: without it,
        // parallel guesses can all read attempts < max before any of them
        // increments, effectively bypassing the attempt cap. The mismatch
        // error is thrown AFTER the transaction commits — throwing inside
        // would roll back the attempts increment and the cap would never
        // be reached.
        $mismatch = null;

        $otp = DB::transaction(function () use ($email, $type, $code, &$mismatch): ?OtpCode {
            $otp = OtpCode::query()
                ->where('email', strtolower(trim($email)))
                ->where('type', $type)
                ->whereNull('used_at')
                ->latest('id')
                ->lockForUpdate()
                ->first();

            if (! $otp) {
                throw new ApiException('Kode OTP tidak ditemukan atau sudah digunakan.', 'OTP_INVALID', 422);
            }

            if ($otp->expires_at->isPast()) {
                throw new ApiException('Kode OTP sudah kedaluwarsa. Silakan kirim ulang.', 'OTP_EXPIRED', 422);
            }

            $maxAttempts = (int) config('wardrop.otp.max_attempts', 5);
            if ($otp->attempts >= $maxAttempts) {
                throw new ApiException('Terlalu banyak percobaan OTP salah. Silakan minta kode baru.', 'OTP_MAX_ATTEMPTS', 422);
            }

            if (! Hash::check($code, $otp->code_hash)) {
                $otp->increment('attempts');
                $mismatch = new ApiException('Kode OTP salah.', 'OTP_MISMATCH', 422);

                return null;
            }

            $otp->update(['used_at' => now()]);

            return $otp;
        });

        if ($mismatch !== null) {
            // Kegagalan OTP dicatat (kode tidak pernah dilog) agar upaya
            // brute-force OTP terlihat di log keamanan.
            Log::warning('auth.otp_verify_failed', [
                'email' => strtolower(trim($email)),
                'type' => $type->value,
            ]);

            throw $mismatch;
        }

        return $otp;
    }

    /**
     * Kirim OTP verifikasi ke nomor HP terdaftar milik user.
     *
     * Mengikuti pola OTP email: cooldown kirim ulang, OTP lama yang belum
     * terpakai diinvalidasi, kode 6 digit di-hash, masa berlaku sama.
     * Bedanya: kunci pencarian adalah nomor HP (kolom phone), dan kode
     * dikirim lewat PhoneOtpSender (driver log/http), bukan email.
     */
    public function sendPhoneVerification(User $user): void
    {
        $phone = trim((string) $user->phone);
        if ($phone === '') {
            throw new ApiException(
                'Akun Anda belum memiliki nomor HP. Isi nomor HP di profil terlebih dahulu.',
                'PHONE_REQUIRED',
                422,
            );
        }

        $type = OtpType::PhoneVerification;
        $cooldown = (int) config('wardrop.otp.resend_cooldown_seconds', 60);
        $latest = OtpCode::query()
            ->where('phone', $phone)
            ->where('type', $type)
            ->latest('id')
            ->first();

        if ($latest && $latest->created_at->gt(now()->subSeconds($cooldown))) {
            $waitSeconds = (int) ceil($cooldown - $latest->created_at->diffInSeconds(now()));
            throw new ApiException(
                "Tunggu {$waitSeconds} detik sebelum meminta kode OTP baru.",
                'OTP_COOLDOWN',
                429,
            );
        }

        // Invalidate previous unused phone OTPs
        OtpCode::query()
            ->where('phone', $phone)
            ->where('type', $type)
            ->whereNull('used_at')
            ->update(['used_at' => now()]);

        $plainCode = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $expiresMinutes = (int) config('wardrop.otp.expires_minutes', 10);

        $otp = OtpCode::create([
            'user_id' => $user->id,
            'email' => $user->email,
            'phone' => $phone,
            'type' => $type,
            'code_hash' => Hash::make($plainCode),
            'attempts' => 0,
            'expires_at' => now()->addMinutes($expiresMinutes),
        ]);

        try {
            $this->phoneSender->send($phone, $plainCode, $expiresMinutes);
        } catch (Throwable $e) {
            // Pengiriman gagal: invalidasi kode yang baru dibuat agar user
            // bisa langsung meminta kode baru tanpa menunggu cooldown.
            $otp->update(['used_at' => now()]);

            throw $e;
        }
    }

    /**
     * Verifikasi OTP nomor HP untuk user login. Pola penguncian baris dan
     * batas percobaan sama persis dengan verify() jalur email; kuncinya
     * nomor HP user saat ini + user_id, jadi kode untuk nomor lama tidak
     * berlaku setelah user mengganti nomor.
     */
    public function verifyPhoneVerification(User $user, string $code): OtpCode
    {
        $phone = trim((string) $user->phone);
        if ($phone === '') {
            throw new ApiException(
                'Akun Anda belum memiliki nomor HP. Isi nomor HP di profil terlebih dahulu.',
                'PHONE_REQUIRED',
                422,
            );
        }

        $mismatch = null;

        $otp = DB::transaction(function () use ($user, $phone, $code, &$mismatch): ?OtpCode {
            $otp = OtpCode::query()
                ->where('user_id', $user->id)
                ->where('phone', $phone)
                ->where('type', OtpType::PhoneVerification)
                ->whereNull('used_at')
                ->latest('id')
                ->lockForUpdate()
                ->first();

            if (! $otp) {
                throw new ApiException('Kode OTP tidak ditemukan atau sudah digunakan.', 'OTP_INVALID', 422);
            }

            if ($otp->expires_at->isPast()) {
                throw new ApiException('Kode OTP sudah kedaluwarsa. Silakan kirim ulang.', 'OTP_EXPIRED', 422);
            }

            $maxAttempts = (int) config('wardrop.otp.max_attempts', 5);
            if ($otp->attempts >= $maxAttempts) {
                throw new ApiException('Terlalu banyak percobaan OTP salah. Silakan minta kode baru.', 'OTP_MAX_ATTEMPTS', 422);
            }

            if (! Hash::check($code, $otp->code_hash)) {
                $otp->increment('attempts');
                $mismatch = new ApiException('Kode OTP salah.', 'OTP_MISMATCH', 422);

                return null;
            }

            $otp->update(['used_at' => now()]);

            return $otp;
        });

        if ($mismatch !== null) {
            Log::warning('auth.phone_otp_verify_failed', [
                'user_id' => $user->id,
            ]);

            throw $mismatch;
        }

        return $otp;
    }
}
