<?php

namespace App\Notifications\Concerns;

use App\Models\Order;

/**
 * Bentuk payload `data` yang seragam untuk semua notifikasi pesanan
 * (channel database). Frontend membaca `event` untuk membedakan jenis
 * kejadian, `title`/`message` untuk ditampilkan, dan `url` relatif
 * untuk navigasi.
 */
trait OrderNotificationPayload
{
    /**
     * @param  array<string, mixed>  $extra
     * @return array<string, mixed>
     */
    protected function orderPayload(Order $order, string $event, string $title, string $message, string $url, array $extra = []): array
    {
        return array_merge([
            'event' => $event,
            'title' => $title,
            'message' => $message,
            'order_id' => $order->id,
            'order_number' => $order->order_number,
            'url' => $url,
        ], $extra);
    }

    protected function buyerOrderUrl(Order $order): string
    {
        return '/orders/'.$order->order_number;
    }

    protected function frontendUrl(string $relativeUrl): string
    {
        $base = rtrim((string) config('wardrop.frontend_url', config('app.url')), '/');

        return $base.$relativeUrl;
    }
}
