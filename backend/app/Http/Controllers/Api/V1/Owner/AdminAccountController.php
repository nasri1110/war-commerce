<?php

namespace App\Http\Controllers\Api\V1\Owner;

use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rules\Password;

class AdminAccountController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    public function index(): JsonResponse
    {
        $admins = User::query()
            ->where('role', UserRole::Admin->value)
            ->latest('id')
            ->get(['id', 'name', 'email', 'phone', 'role', 'is_active', 'created_at']);

        return $this->success($admins);
    }

    public function store(Request $request): JsonResponse
    {
        // Normalize before `unique` runs (stored emails are lowercased),
        // otherwise a case-variant duplicate passes validation and fails
        // as a 500 on the database unique index.
        $request->merge([
            'email' => strtolower(trim((string) $request->input('email', ''))),
        ]);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'email', 'max:150', 'unique:users,email'],
            'phone' => ['required', 'string', 'max:25', 'unique:users,phone'],
            'password' => ['required', Password::min(8)->mixedCase()->numbers()],
        ]);

        $admin = User::create([
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'phone' => $validated['phone'],
            'password' => $validated['password'],
            'role' => UserRole::Admin,
            'email_verified_at' => now(),
            'phone_verified_at' => now(),
            'is_active' => true,
        ]);

        $this->audit->record($request->user(), 'owner.admin_created', User::class, $admin->id, null, [
            'email' => $admin->email,
            'name' => $admin->name,
        ]);

        return $this->created($admin, 'Akun Admin berhasil dibuat.');
    }

    public function toggleActive(Request $request, int $id): JsonResponse
    {
        $admin = User::query()->where('role', UserRole::Admin->value)->findOrFail($id);
        $old = $admin->is_active;

        $admin->update(['is_active' => ! $old]);
        if (! $admin->is_active) {
            $admin->tokens()->delete();
        }

        $this->audit->record(
            $request->user(),
            'owner.admin_toggled',
            User::class,
            $admin->id,
            ['is_active' => $old],
            ['is_active' => $admin->is_active],
        );

        return $this->success($admin->fresh(), 'Status akun Admin diperbarui.');
    }
}
