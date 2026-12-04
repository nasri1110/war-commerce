<?php

namespace App\Traits;

use Illuminate\Http\JsonResponse;

trait ApiResponse
{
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
