<?php

namespace App\Traits;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\JsonResponse;

trait ApiResponse
{
    /**
     * Success response for a paginated list: the paginator stays in
     * `data` (items under `data.data`, as existing clients expect)
     * and the page counters are mirrored into `meta.pagination` so
     * the frontend does not have to dig them out of the paginator.
     */
    protected function paginated(LengthAwarePaginator $paginator, string $message = 'OK', array $extraMeta = []): JsonResponse
    {
        return $this->success($paginator, $message, 200, array_merge([
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'from' => $paginator->firstItem(),
                'to' => $paginator->lastItem(),
            ],
        ], $extraMeta));
    }

    protected function success(
        mixed $data = null,
        string $message = 'OK',
        int $status = 200,
        array $meta = [],
    ): JsonResponse {
        return response()->json([
            'success' => true,
            'message' => $message,
            'data' => $data,
            'meta' => array_merge([
                'server_time' => now()->toISOString(),
            ], $meta),
        ], $status);
    }

    protected function created(
        mixed $data = null,
        string $message = 'Created',
        array $meta = [],
    ): JsonResponse {
        return $this->success($data, $message, 201, $meta);
    }

    protected function error(
        string $message,
        string $errorCode = 'BAD_REQUEST',
        int $status = 422,
        array $errors = [],
    ): JsonResponse {
        return response()->json([
            'success' => false,
            'error_code' => $errorCode,
            'message' => $message,
            'errors' => $errors,
            'meta' => [
                'server_time' => now()->toISOString(),
            ],
        ], $status);
    }
}
