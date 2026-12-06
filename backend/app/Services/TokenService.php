<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * Penerbitan & pencabutan pasangan access token + refresh token
 * mengikuti pola enterprise pada umumnya:
 *
 * - Access token berumur pendek (default 60 menit) dengan ability
 *   `api:access` — hanya token ini yang boleh mengakses API biasa.
 * - Refresh token berumur lebih panjang (default 30 hari) dengan
 *   ability `token:refresh` saja — hanya boleh dipakai ke endpoint
 *   POST /auth/refresh, tidak bisa mengakses API biasa.
 * - Setiap refresh token dirotasi setiap dipakai: token lama ditandai
 *   rotated_at (baris dipertahankan untuk reuse detection) dan
 *   diterbitkan pasangan baru dalam token family yang sama.
 *
 * Masa berlaku ditegakkan lewat kolom expires_at per token; config
 * sanctum.expiration berperan sebagai batas global (sama dengan masa
 * berlaku refresh token) sehingga token lama tanpa expires_at tetap
 * mati paling lambat 30 hari setelah dibuat.
 */
class TokenService
{
    public const ACCESS_ABILITY = 'api:access';

    public const REFRESH_ABILITY = 'token:refresh';

    public const REFRESH_NAME_SUFFIX = ':refresh';

    /**
     * Terbitkan pasangan access + refresh token baru untuk satu sesi.
     *
     * @return array{access_token: string, refresh_token: string, expires_in: int, family_id: string}
     */
    public function issuePair(User $user, string $deviceName, ?string $familyId = null): array
    {
        $familyId ??= (string) Str::uuid();
        $accessMinutes = $this->accessTokenMinutes();
        $refreshMinutes = $this->refreshTokenMinutes();

        $access = $user->createToken(
            $deviceName,
            [self::ACCESS_ABILITY],
            now()->addMinutes($accessMinutes),
        );
        $access->accessToken->forceFill(['family_id' => $familyId])->save();

        $refresh = $user->createToken(
            $deviceName.self::REFRESH_NAME_SUFFIX,
            [self::REFRESH_ABILITY],
            now()->addMinutes($refreshMinutes),
        );
        $refresh->accessToken->forceFill(['family_id' => $familyId])->save();

        return [
            'access_token' => $access->plainTextToken,
            'refresh_token' => $refresh->plainTextToken,
            'expires_in' => $accessMinutes * 60,
            'family_id' => $familyId,
        ];
    }

    /**
     * Rotasi refresh token: token lama ditandai sudah dirotasi (dan
     * dimatikan untuk guard Sanctum lewat expires_at lampau), lalu
     * diterbitkan pasangan baru dalam family yang sama.
     *
     * @return array{access_token: string, refresh_token: string, expires_in: int, family_id: string}
     */
    public function rotate(PersonalAccessToken $refreshToken): array
    {
        /** @var User $user */
        $user = $refreshToken->tokenable;

        $refreshToken->forceFill([
            'rotated_at' => now(),
            'expires_at' => now(),
        ])->save();

        $deviceName = Str::endsWith($refreshToken->name, self::REFRESH_NAME_SUFFIX)
            ? Str::beforeLast($refreshToken->name, self::REFRESH_NAME_SUFFIX)
            : $refreshToken->name;

        return $this->issuePair($user, $deviceName, $refreshToken->family_id);
    }

    /**
     * Cabut seluruh pasangan token dalam satu family (logout satu sesi).
     * Token lama tanpa family_id hanya mencabut dirinya sendiri.
     */
    public function revokeFamily(PersonalAccessToken $token): void
    {
        if ($token->family_id) {
            PersonalAccessToken::query()
                ->where('tokenable_type', $token->tokenable_type)
                ->where('tokenable_id', $token->tokenable_id)
                ->where('family_id', $token->family_id)
                ->delete();

            return;
        }

        $token->delete();
    }

    public function revokeAll(User $user): void
    {
        $user->tokens()->delete();
    }

    /**
     * Cari token dari plain text-nya tanpa memeriksa kedaluwarsa —
     * pemeriksaan manual diperlukan agar refresh token yang sudah
     * dirotasi tetap bisa dikenali untuk reuse detection.
     */
    public function findToken(string $plainTextToken): ?PersonalAccessToken
    {
        return PersonalAccessToken::findToken($plainTextToken);
    }

    /**
     * Token ini benar-benar refresh token (ability token:refresh saja,
     * bukan wildcard `*` milik token lama/access token).
     */
    public function isRefreshToken(PersonalAccessToken $token): bool
    {
        $abilities = $token->abilities ?? [];

        return in_array(self::REFRESH_ABILITY, $abilities, true)
            && ! in_array('*', $abilities, true);
    }

    /**
     * Kedaluwarsa menurut aturan yang sama dengan guard Sanctum:
     * expires_at lampau ATAU dibuat lebih lama dari batas global
     * config sanctum.expiration.
     */
    public function isExpired(PersonalAccessToken $token): bool
    {
        if ($token->expires_at && $token->expires_at->isPast()) {
            return true;
        }

        $expiration = config('sanctum.expiration');
        if ($expiration && $token->created_at->lte(now()->subMinutes((int) $expiration))) {
            return true;
        }

        return false;
    }

    public function accessTokenMinutes(): int
    {
        return max(1, (int) config('sanctum.access_token_expiration', 60));
    }

    public function refreshTokenMinutes(): int
    {
        return max(1, (int) config('sanctum.refresh_token_expiration', 43200));
    }
}
