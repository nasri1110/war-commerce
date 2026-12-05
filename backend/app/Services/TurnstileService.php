<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Verifikasi token Cloudflare Turnstile untuk checkout war.
 *
 * Kebijakan:
 * - Secret kosong (mode dev) → fitur nonaktif, checkout berjalan normal.
 * - Token hilang/tidak valid → REJECTED (checkout ditolak 422 CAPTCHA_FAILED).
 * - API siteverify tidak terjangkau / respons tidak sehat → UNAVAILABLE
 *   (checkout ditolak 503 CAPTCHA_UNAVAILABLE, fail-closed: perlindungan
 *   anti-bot tidak boleh terbuka hanya karena Cloudflare sedang gangguan).
 */
class TurnstileService
{
    public const STATUS_DISABLED = 'disabled';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_REJECTED = 'rejected';

    public const STATUS_UNAVAILABLE = 'unavailable';

    public function enabled(): bool
    {
        return trim((string) config('wardrop.turnstile.secret_key', '')) !== '';
    }

    /**
     * @return array{status: string, error_codes: list<string>}
     */
    public function verify(?string $token, ?string $remoteIp = null): array
    {
        if (! $this->enabled()) {
            return ['status' => self::STATUS_DISABLED, 'error_codes' => []];
        }

        if ($token === null || trim($token) === '') {
            return ['status' => self::STATUS_REJECTED, 'error_codes' => ['missing-input-response']];
        }

        try {
            $response = Http::timeout(max(1, (int) config('wardrop.turnstile.timeout_seconds', 5)))
                ->asForm()
                ->post((string) config('wardrop.turnstile.siteverify_url'), array_filter([
                    'secret' => (string) config('wardrop.turnstile.secret_key'),
                    'response' => $token,
                    'remoteip' => $remoteIp,
                ], fn ($value): bool => $value !== null && $value !== ''));
        } catch (ConnectionException $e) {
            Log::warning('Turnstile siteverify tidak terjangkau', ['error' => $e->getMessage()]);

            return ['status' => self::STATUS_UNAVAILABLE, 'error_codes' => ['siteverify-unreachable']];
        }

        if (! $response->successful()) {
            Log::warning('Turnstile siteverify mengembalikan status tidak OK', ['status' => $response->status()]);

            return ['status' => self::STATUS_UNAVAILABLE, 'error_codes' => ['siteverify-http-'.$response->status()]];
        }

        $payload = $response->json();
        if (! is_array($payload) || ! array_key_exists('success', $payload)) {
            Log::warning('Turnstile siteverify mengembalikan payload tidak dikenal');

            return ['status' => self::STATUS_UNAVAILABLE, 'error_codes' => ['siteverify-malformed']];
        }

        if ($payload['success'] === true) {
            return ['status' => self::STATUS_VERIFIED, 'error_codes' => []];
        }

        return [
            'status' => self::STATUS_REJECTED,
            'error_codes' => array_values(array_map('strval', (array) ($payload['error-codes'] ?? []))),
        ];
    }
}
