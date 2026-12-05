<?php

namespace App\Services;

use App\Models\WarEvent;
use App\Models\WarEventItem;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Redis;

class WarStockService
{
    private const LUA_RESERVE = <<<'LUA'
local current = redis.call('GET', KEYS[1])
if not current then
    return -2
end
current = tonumber(current)
local qty = tonumber(ARGV[1])
if current < qty then
    return -1
end
return redis.call('DECRBY', KEYS[1], qty)
LUA;

    public function key(int $warEventItemId): string
    {
        return "wardrop:war_stock:{$warEventItemId}";
    }

    public function syncEventToRedis(WarEvent $event): void
    {
        if (! $this->enabled()) {
            return;
        }

        $event->loadMissing('items');
        foreach ($event->items as $item) {
            Redis::set($this->key($item->id), $item->remaining_stock);
        }
    }

    public function syncItemToRedis(WarEventItem $item): void
    {
        if (! $this->enabled()) {
            return;
        }

        Redis::set($this->key($item->id), $item->remaining_stock);
    }

    public function reserve(int $warEventItemId, int $qty): bool
    {
        if (! $this->enabled()) {
            return true;
        }

        $key = $this->key($warEventItemId);
        $result = (int) Redis::eval(self::LUA_RESERVE, 1, $key, $qty);

        if ($result === -2) {
            // Self-heal missing Redis key lazily using short lock
            Cache::lock("wardrop:init_stock:{$warEventItemId}", 3)->block(3, function () use ($warEventItemId, $key): void {
                if (! Redis::exists($key)) {
                    $stock = (int) (WarEventItem::query()->whereKey($warEventItemId)->value('remaining_stock') ?? 0);
                    Redis::set($key, $stock);
                }
            });

            $result = (int) Redis::eval(self::LUA_RESERVE, 1, $key, $qty);
        }

        return $result >= 0;
    }

    public function release(int $warEventItemId, int $qty): void
    {
        if (! $this->enabled() || $qty <= 0) {
            return;
        }

        $key = $this->key($warEventItemId);
        if (Redis::exists($key)) {
            Redis::incrby($key, $qty);
        }
    }

    public function removeItemFromRedis(int $warEventItemId): void
    {
        if (! $this->enabled()) {
            return;
        }

        Redis::del($this->key($warEventItemId));
    }

    public function removeEventFromRedis(WarEvent $event): void
    {
        if (! $this->enabled()) {
            return;
        }

        $event->loadMissing('items');
        foreach ($event->items as $item) {
            Redis::del($this->key($item->id));
        }
    }

    private function enabled(): bool
    {
        return (bool) config('wardrop.redis_stock_gate', true);
    }
}
