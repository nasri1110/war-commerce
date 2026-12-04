<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>Kode OTP WarDrop</title>
</head>
<body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px; color: #0f172a;">
    <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 12px; padding: 24px; border: 1px solid #e2e8f0;">
        <h2 style="margin-top: 0; color: #111827;">Halo, {{ $recipientName }}</h2>
        <p style="font-size: 14px; line-height: 1.6;">
            @if ($type === \App\Enums\OtpType::Register)
                Gunakan kode OTP berikut untuk memverifikasi akun WarDrop Anda:
            @else
                Gunakan kode OTP berikut untuk mengatur ulang password akun WarDrop Anda:
            @endif
        </p>
        <div style="margin: 24px 0; padding: 16px; background: #0f172a; color: #ffffff; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 8px;">
            {{ $code }}
        </div>
        <p style="font-size: 13px; color: #475569;">
            Kode ini berlaku selama <strong>{{ $expiresMinutes }} menit</strong>. Jangan bagikan kode ini kepada siapa pun.
        </p>
    </div>
</body>
</html>
