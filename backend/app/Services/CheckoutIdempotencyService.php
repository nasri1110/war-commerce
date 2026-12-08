<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\IdempotencyKey;
use App\Models\Order;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CheckoutIdempotencyService
{
    public const SCOPE = 'checkout';

    private const RETENTION_HOURS = 24;

    private const STALE_PROCESSING_MINUTES = 2;

    /**
     * Klaim satu Idempotency-Key secara atomik.
     *
     * Kembalian berupa record yang boleh diproses pemanggil, atau order
     * lama yang harus diputar ulang untuk retry yang sama. Unique
     * constraint database adalah penjaga terakhir saat dua request
     * datang bersamaan; cache/Redis tidak dijadikan sumber kebenaran.
     *
     * @return array{record: IdempotencyKey|null, replay: Order|null}
     */
    public function claim(User $user, ?string $key, string $requestHash): array
    {
        if ($key === null || trim($key) === '') {
            return ['record' => null, 'replay' => null];
        }

        $key = trim($key);
        if (strlen($key) < 8 || strlen($key) > 128 || preg_match('/^[A-Za-z0-9._:-]+$/', $key) !== 1) {
            throw new ApiException(
                'Idempotency-Key tidak valid.',
                'INVALID_IDEMPOTENCY_KEY',
                422,
            );
        }

        $keyHash = hash('sha256', $key);
        $claimToken = (string) Str::uuid();
        $now = now();

        return DB::transaction(function () use ($user, $keyHash, $requestHash, $claimToken, $now): array {
            IdempotencyKey::query()->insertOrIgnore([
                'user_id' => $user->id,
                'scope' => self::SCOPE,
                'key_hash' => $keyHash,
                'request_hash' => $requestHash,
                'claim_token' => $claimToken,
                'status' => IdempotencyKey::STATUS_PROCESSING,
                'order_id' => null,
                'completed_at' => null,
                'expires_at' => $now->copy()->addHours(self::RETENTION_HOURS),
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            /** @var IdempotencyKey $record */
            $record = IdempotencyKey::query()
                ->where('user_id', $user->id)
                ->where('scope', self::SCOPE)
                ->where('key_hash', $keyHash)
                ->lockForUpdate()
                ->firstOrFail();

            if ($record->claim_token === $claimToken) {
                return ['record' => $record, 'replay' => null];
            }

            $expired = $record->expires_at->lte($now);
            if (! $expired && ! hash_equals($record->request_hash, $requestHash)) {
                throw new ApiException(
                    'Idempotency-Key sudah dipakai untuk checkout yang berbeda.',
                    'IDEMPOTENCY_KEY_REUSED',
                    409,
                );
            }

            if (! $expired && $record->status === IdempotencyKey::STATUS_COMPLETED && $record->order_id !== null) {
                $order = Order::query()->with(['items', 'payment', 'warEvent'])->find($record->order_id);
                if ($order !== null) {
                    return ['record' => null, 'replay' => $order];
                }
            }

            $staleProcessing = $record->status === IdempotencyKey::STATUS_PROCESSING
                && $record->updated_at->lte($now->copy()->subMinutes(self::STALE_PROCESSING_MINUTES));

            // Proses lama mungkin mati setelah order commit tetapi sebelum
            // menandai selesai. Putar order itu, jangan buat order kedua.
            if (! $expired && $staleProcessing && $record->order_id !== null) {
                $order = Order::query()->with(['items', 'payment', 'warEvent'])->find($record->order_id);
                if ($order !== null) {
                    return ['record' => null, 'replay' => $order];
                }
            }

            $canReclaim = $expired
                || $record->status === IdempotencyKey::STATUS_FAILED
                || $staleProcessing
                || ($record->status === IdempotencyKey::STATUS_COMPLETED && $record->order_id === null);

            if (! $canReclaim) {
                throw new ApiException(
                    'Checkout dengan Idempotency-Key ini masih diproses. Coba lagi beberapa detik.',
                    'IDEMPOTENCY_IN_PROGRESS',
                    409,
                );
            }

            $record->forceFill([
                'request_hash' => $requestHash,
                'claim_token' => $claimToken,
                'status' => IdempotencyKey::STATUS_PROCESSING,
                'order_id' => null,
                'completed_at' => null,
                'expires_at' => $now->copy()->addHours(self::RETENTION_HOURS),
            ])->save();

            return ['record' => $record->fresh(), 'replay' => null];
        });
    }

    public function attachOrder(?IdempotencyKey $record, Order $order): void
    {
        if ($record === null) {
            return;
        }

        IdempotencyKey::query()
            ->whereKey($record->id)
            ->where('claim_token', $record->claim_token)
            ->where('status', IdempotencyKey::STATUS_PROCESSING)
            ->update(['order_id' => $order->id, 'updated_at' => now()]);
    }

    public function complete(?IdempotencyKey $record, Order $order): void
    {
        if ($record === null) {
            return;
        }

        IdempotencyKey::query()
            ->whereKey($record->id)
            ->where('claim_token', $record->claim_token)
            ->where('status', IdempotencyKey::STATUS_PROCESSING)
            ->update([
                'status' => IdempotencyKey::STATUS_COMPLETED,
                'order_id' => $order->id,
                'completed_at' => now(),
                'expires_at' => now()->addHours(self::RETENTION_HOURS),
                'updated_at' => now(),
            ]);
    }

    public function fail(?IdempotencyKey $record): void
    {
        if ($record === null) {
            return;
        }

        IdempotencyKey::query()
            ->whereKey($record->id)
            ->where('claim_token', $record->claim_token)
            ->where('status', IdempotencyKey::STATUS_PROCESSING)
            ->update([
                'status' => IdempotencyKey::STATUS_FAILED,
                'completed_at' => null,
                'updated_at' => now(),
            ]);
    }

    /**
     * Hash payload checkout yang menentukan identitas transaksi.
     * Isi keranjang sengaja tidak dimasukkan: setelah checkout sukses
     * item keranjang terhapus, dan retry yang sah harus tetap dikenali
     * sebagai transaksi yang sama.
     *
     * @param  array<string, mixed>  $payload
     */
    public function requestHash(array $payload): string
    {
        if (isset($payload['cart_item_ids']) && is_array($payload['cart_item_ids'])) {
            $ids = array_map('intval', $payload['cart_item_ids']);
            sort($ids);
            $payload['cart_item_ids'] = array_values(array_unique($ids));
        }

        ksort($payload);

        return hash('sha256', json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }
}
