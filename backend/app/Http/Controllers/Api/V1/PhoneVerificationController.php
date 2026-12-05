<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\OtpService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PhoneVerificationController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly OtpService $otpService) {}

    public function sendOtp(Request $request): JsonResponse
    {
        $user = $request->user();

        if (empty($user->phone)) {
            throw new ApiException(
                'Akun Anda belum memiliki nomor HP. Isi nomor HP di profil terlebih dahulu.',
                'PHONE_REQUIRED',
                422,
            );
        }

        if ($user->phone_verified_at !== null) {
            throw new ApiException('Nomor HP Anda sudah terverifikasi.', 'PHONE_ALREADY_VERIFIED', 422);
        }

        $this->otpService->sendPhoneVerification($user);

        return $this->success([
            'phone' => $user->phone,
            'expires_minutes' => (int) config('wardrop.otp.expires_minutes', 10),
        ], 'Kode OTP telah dikirim ke nomor HP Anda.');
    }

    public function verifyOtp(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'digits:6'],
        ]);

        $user = $request->user();

        if ($user->phone_verified_at !== null) {
            throw new ApiException('Nomor HP Anda sudah terverifikasi.', 'PHONE_ALREADY_VERIFIED', 422);
        }

        $this->otpService->verifyPhoneVerification($user, $validated['code']);

        $user->update(['phone_verified_at' => now()]);

        return $this->success([
            'phone_verified' => true,
            'phone_verified_at' => $user->fresh()->phone_verified_at?->toISOString(),
        ], 'Nomor HP berhasil diverifikasi.');
    }
}
