<?php

namespace App\Enums;

enum UserRole: string
{
    case Owner = 'owner';
    case Admin = 'admin';
    case User = 'user';

    public function label(): string
    {
        return match ($this) {
            self::Owner => 'Owner',
            self::Admin => 'Admin',
            self::User => 'Customer',
        };
    }

    public function isStaff(): bool
    {
        return in_array($this, [self::Owner, self::Admin], true);
    }
}
