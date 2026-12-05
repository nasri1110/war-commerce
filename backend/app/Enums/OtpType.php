<?php

namespace App\Enums;

enum OtpType: string
{
    case Register = 'register';
    case ResetPassword = 'reset_password';
    case PhoneVerification = 'phone_verification';
}
