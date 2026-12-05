<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\DatabaseNotification;

class NotificationController extends Controller
{
    use ApiResponse;

    /**
     * Daftar notifikasi milik user login, terbaru dulu.
     * Semua query dibatasi relasi user login (IDOR-safe).
     */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $paginator = $request->user()
            ->notifications()
            ->latest('created_at')
            ->paginate($validated['per_page'] ?? 15);

        $paginator->through(fn (DatabaseNotification $notification): array => $this->present($notification));

        return $this->paginated($paginator);
    }

    public function unreadCount(Request $request): JsonResponse
    {
        return $this->success([
            'count' => $request->user()->unreadNotifications()->count(),
        ]);
    }

    public function markRead(Request $request, string $id): JsonResponse
    {
        // firstOrFail pada relasi user login: notifikasi milik user lain
        // menghasilkan 404 (bukan 403) agar keberadaannya tidak bocor.
        $notification = $request->user()
            ->notifications()
            ->whereKey($id)
            ->firstOrFail();

        $notification->markAsRead();

        return $this->success($this->present($notification->fresh()), 'Notifikasi ditandai dibaca.');
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $updated = $request->user()
            ->unreadNotifications()
            ->update(['read_at' => now()]);

        return $this->success([
            'updated' => $updated,
        ], 'Semua notifikasi ditandai dibaca.');
    }

    /**
     * @return array<string, mixed>
     */
    private function present(DatabaseNotification $notification): array
    {
        return [
            'id' => $notification->id,
            'type' => $notification->type,
            'data' => $notification->data,
            'read_at' => $notification->read_at?->toISOString(),
            'created_at' => $notification->created_at?->toISOString(),
        ];
    }
}
