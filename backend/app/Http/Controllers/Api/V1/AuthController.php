<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\OtpType;
use App\Enums\UserRole;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\OtpService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly OtpService $otpService) {}

    public function register(Request $request): JsonResponse
    {
        // Normalize BEFORE the unique rules run: the stored values are
        // lowercased / 62-prefixed, so validating the raw input would let
        // "Budi@x.com" or "62812..." slip past `unique` and then explode
        // as a 500 on the database unique index instead of a clean 422.
        $request->merge([
            'email' => strtolower(trim((string) $request->input('email', ''))),
            'phone' => $this->normalizePhone((string) $request->input('phone', '')),
        ]);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'string', 'email:rfc', 'max:150', 'unique:users,email'],
            'phone' => ['required', 'string', 'regex:/^(\+62|62|0)8[1-9][0-9]{7,11}$/', 'unique:users,phone'],
            'password' => ['required', 'confirmed', Password::min(8)->mixedCase()->numbers()],
        ]);

        $user = User::create([
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'phone' => $this->normalizePhone($validated['phone']),
            'password' => $validated['password'],
            'role' => UserRole::User,
            'is_active' => true,
        ]);

        $this->otpService->send($user, OtpType::Register);

        return $this->created([
            'user' => $this->serializeUser($user),
            'requires_otp_verification' => true,
        ], 'Registrasi berhasil. Kode OTP telah dikirim ke email Anda.');
    }

    public function verifyOtp(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'code' => ['required', 'digits:6'],
        ]);

        $email = strtolower(trim($validated['email']));
        $this->otpService->verify($email, OtpType::Register, $validated['code']);

        $user = User::query()->where('email', $email)->firstOrFail();
        // OTP register hanya membuktikan kepemilikan email. phone_verified_at
        // TIDAK ikut diisi di sini — verifikasi nomor HP punya jalur OTP
        // sendiri (PhoneVerificationController) yang mengirim kode ke nomor HP.
        $user->update([
            'email_verified_at' => $user->email_verified_at ?? now(),
        ]);

        $token = $user->createToken('web-app')->plainTextToken;

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'user' => $this->serializeUser($user->fresh()),
        ], 'Verifikasi akun berhasil.');
    }

    public function resendOtp(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'type' => ['sometimes', 'in:register,reset_password'],
        ]);

        $type = OtpType::from($validated['type'] ?? OtpType::Register->value);
        $user = User::query()->where('email', strtolower(trim($validated['email'])))->first();

        // Respons dibuat seragam untuk email terdaftar/tidak dan untuk
        // akun yang sudah terverifikasi, agar endpoint ini tidak bisa
        // dipakai memetakan email mana yang terdaftar (enumerasi akun).
        if ($user && ! ($type === OtpType::Register && $user->email_verified_at !== null)) {
            $this->otpService->send($user, $type);
        }

        return $this->success(null, 'Jika email terdaftar, kode OTP akan dikirimkan.');
    }

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'device_name' => ['sometimes', 'string', 'max:80'],
        ]);

        $user = User::query()->where('email', strtolower(trim($validated['email'])))->first();

        if (! $user || ! Hash::check($validated['password'], $user->password)) {
            // Catatan keamanan: kegagalan login dicatat (tanpa password)
            // agar lonjakan credential stuffing terlihat di log.
            Log::warning('auth.login_failed', [
                'email' => strtolower(trim($validated['email'])),
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent(),
            ]);

            throw new ApiException('Email atau password salah.', 'INVALID_CREDENTIALS', 401);
        }

        if (! $user->is_active) {
            throw new ApiException('Akun Anda sedang dinonaktifkan.', 'ACCOUNT_INACTIVE', 403);
        }

        if ($user->email_verified_at === null) {
            throw new ApiException(
                'Akun belum diverifikasi. Silakan masukkan kode OTP dari email Anda.',
                'EMAIL_NOT_VERIFIED',
                403,
            );
        }

        $token = $user->createToken($validated['device_name'] ?? 'web-app')->plainTextToken;

        Log::info('auth.login_succeeded', [
            'user_id' => $user->id,
            'email' => $user->email,
            'ip' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ]);

        return $this->success([
            'token' => $token,
            'token_type' => 'Bearer',
            'user' => $this->serializeUser($user),
        ], 'Login berhasil.');
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
        ]);

        $user = User::query()->where('email', strtolower(trim($validated['email'])))->first();
        if ($user) {
            $this->otpService->send($user, OtpType::ResetPassword);
        }

        return $this->success(null, 'Jika email terdaftar, kode reset password telah dikirim.');
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'code' => ['required', 'digits:6'],
            'password' => ['required', 'confirmed', Password::min(8)->mixedCase()->numbers()],
        ]);

        $email = strtolower(trim($validated['email']));
        $this->otpService->verify($email, OtpType::ResetPassword, $validated['code']);

        $user = User::query()->where('email', $email)->firstOrFail();
        $user->update(['password' => $validated['password']]);
        $user->tokens()->delete();

        Log::info('auth.password_reset', [
            'user_id' => $user->id,
            'email' => $user->email,
            'ip' => $request->ip(),
        ]);

        return $this->success(null, 'Password berhasil diperbarui. Silakan login kembali.');
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()?->currentAccessToken()?->delete();

        return $this->success(null, 'Logout berhasil.');
    }

    public function logoutAll(Request $request): JsonResponse
    {
        $request->user()?->tokens()->delete();

        return $this->success(null, 'Semua sesi perangkat berhasil dikeluarkan.');
    }

    public function me(Request $request): JsonResponse
    {
        return $this->success([
            'user' => $this->serializeUser($request->user()),
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();

        // Same normalization-before-unique reasoning as register(): stored
        // phones are 62-prefixed, so the unique check must see that form.
        $request->merge([
            'phone' => $this->normalizePhone((string) $request->input('phone', '')),
        ]);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'phone' => [
                'required',
                'string',
                'regex:/^(\+62|62|0)8[1-9][0-9]{7,11}$/',
                'unique:users,phone,'.$user->id,
            ],
        ]);

        $newPhone = $this->normalizePhone($validated['phone']);

        $user->update([
            'name' => trim($validated['name']),
            'phone' => $newPhone,
            // Nomor diganti = bukti kepemilikan lama gugur; user harus
            // memverifikasi nomor baru lewat OTP HP. Nomor sama = status
            // verifikasi dipertahankan (dan tidak pernah diisi otomatis).
            'phone_verified_at' => $newPhone === $user->phone ? $user->phone_verified_at : null,
        ]);

        return $this->success(['user' => $this->serializeUser($user->fresh())], 'Profil diperbarui.');
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'confirmed', Password::min(8)->mixedCase()->numbers()],
        ]);

        if (! Hash::check($validated['current_password'], $user->password)) {
            throw new ApiException('Password saat ini tidak sesuai.', 'INVALID_CURRENT_PASSWORD', 422);
        }

        $user->update(['password' => $validated['password']]);

        // Revoke every other session: a password change is exactly what a
        // user does when a token may be stolen, so old tokens must not
        // survive it (resetPassword already deletes all tokens). The
        // current token stays valid so the user is not logged out.
        $currentTokenId = $user->currentAccessToken()?->id;
        $user->tokens()
            ->when($currentTokenId !== null, fn ($q) => $q->where('id', '!=', $currentTokenId))
            ->delete();

        return $this->success(null, 'Password berhasil diganti.');
    }

    private function normalizePhone(string $raw): string
    {
        $digits = preg_replace('/\D+/', '', $raw) ?? '';
        if (str_starts_with($digits, '0')) {
            return '62'.substr($digits, 1);
        }

        return $digits;
    }

    private function serializeUser(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => $user->phone,
            'role' => $user->role->value,
            'role_label' => $user->role->label(),
            'email_verified' => $user->email_verified_at !== null,
            'phone_verified' => $user->phone_verified_at !== null,
            'phone_verified_at' => $user->phone_verified_at?->toISOString(),
            'is_cod_blocked' => $user->is_cod_blocked,
            'cod_blocked_reason' => $user->cod_blocked_reason,
            'is_active' => $user->is_active,
            'created_at' => $user->created_at?->toISOString(),
        ];
    }
}
