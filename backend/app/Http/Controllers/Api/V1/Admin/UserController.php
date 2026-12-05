<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class UserController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $query = User::query()
            ->where('role', UserRole::User->value)
            ->withCount('orders')
            ->latest('id');

        if ($search = trim((string) $request->query('q', ''))) {
            // Same portable case-insensitive pattern as the product
            // search: LOWER() on both sides (plain LIKE is
            // case-sensitive on PostgreSQL), wildcards escaped.
            $pattern = '%'.mb_strtolower(addcslashes($search, '%_\\')).'%';
            $query->where(function ($q) use ($pattern): void {
                $q->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(phone) LIKE ? ESCAPE '\\'", [$pattern]);
            });
        }

        return $this->paginated($query->paginate($validated['per_page'] ?? 20));
    }

    public function toggleCodBlock(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'is_cod_blocked' => ['required', 'boolean'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        $customer = User::query()->where('role', UserRole::User->value)->findOrFail($id);
        $old = ['is_cod_blocked' => $customer->is_cod_blocked, 'reason' => $customer->cod_blocked_reason];

        $customer->update([
            'is_cod_blocked' => $validated['is_cod_blocked'],
            'cod_blocked_reason' => $validated['is_cod_blocked'] ? ($validated['reason'] ?? 'Diblokir oleh Admin') : null,
        ]);

        $this->audit->record(
            $request->user(),
            'user.cod_access_updated',
            User::class,
            $customer->id,
            $old,
            ['is_cod_blocked' => $customer->is_cod_blocked, 'reason' => $customer->cod_blocked_reason],
        );

        return $this->success($customer->fresh(), 'Status akses COD pelanggan diperbarui.');
    }
}
