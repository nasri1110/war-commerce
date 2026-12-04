<?php

namespace App\Exceptions;

use RuntimeException;

class ApiException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly string $errorCode = 'BAD_REQUEST',
        public readonly int $status = 422,
        public readonly array $errors = [],
    ) {
        parent::__construct($message, $status);
    }
}
