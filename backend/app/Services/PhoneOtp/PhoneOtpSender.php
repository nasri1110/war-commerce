<?php

namespace App\Services\PhoneOtp;

/**
 * Pengirim kode OTP ke nomor HP (SMS/WhatsApp gateway).
 *
 * Driver dipilih lewat config `wardrop.phone_otp.driver`
 * (env PHONE_OTP_DRIVER): 'log' untuk dev, 'http' untuk gateway HTTP
 * generik. Binding interface ini diatur di AppServiceProvider.
 */
interface PhoneOtpSender
{
    /**
     * Kirim kode OTP polos ke nomor HP tujuan.
     *
     * @throws \App\Exceptions\ApiException bila pengiriman gagal
     */
    public function send(string $phone, string $code, int $expiresMinutes): void;
}
