<?php

namespace App\Mail;

use App\Enums\OtpType;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class OtpMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $code,
        public readonly OtpType $type,
        public readonly int $expiresMinutes,
        public readonly string $recipientName,
    ) {}

    public function envelope(): Envelope
    {
        $subject = $this->type === OtpType::Register
            ? 'Kode Verifikasi Akun WarDrop'
            : 'Kode Reset Password WarDrop';

        return new Envelope(subject: $subject);
    }

    public function content(): Content
    {
        return new Content(view: 'emails.otp');
    }
}
