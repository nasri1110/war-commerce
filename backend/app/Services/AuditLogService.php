<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Http\Request;

class AuditLogService
{
    public function __construct(private readonly ?Request $request = null) {}

    public function record(
        ?User $actor,
        string $action,
        string $subjectType,
        int|string|null $subjectId,
        ?array $oldValues = null,
        ?array $newValues = null,
    ): AuditLog {
        $req = $this->request ?? request();

        return AuditLog::create([
            'actor_id' => $actor?->id,
            'action' => $action,
            'subject_type' => $subjectType,
            'subject_id' => $subjectId !== null ? (string) $subjectId : null,
            'old_values' => $oldValues,
            'new_values' => $newValues,
            'ip_address' => $req?->ip(),
            'user_agent' => $req?->userAgent() ? substr((string) $req->userAgent(), 0, 255) : null,
            'created_at' => now(),
        ]);
    }
}
