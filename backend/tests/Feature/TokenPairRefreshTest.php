<?php

namespace Tests\Feature;

use App\Mail\OtpMail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\PersonalAccessToken;
use Mockery;
use Tests\TestCase;

/**
 * Pola token enterprise: access token berumur pendek (60 menit,
 * ability api:access) + refresh token berumur panjang (30 hari,
 * ability token:refresh) yang dirotasi setiap dipakai, dengan reuse
 * detection yang mencabut semua token pengguna.
 */
class TokenPairRefreshTest extends TestCase
{
    use RefreshDatabase;

    private function loginPair(User $user): array
    {
        $res = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'Secret123!',
        ])->assertStatus(200);

        return [
            'access' => $res->json('data.token'),
            'refresh' => $res->json('data.refresh_token'),
            'expires_in' => $res->json('data.expires_in'),
        ];
    }

    private function bearer(string $token): array
    {
        return ['Authorization' => 'Bearer '.$token];
    }

    public function test_login_returns_token_pair_and_access_token_works(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);

        $res = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'Secret123!',
        ])->assertStatus(200)
            ->assertJsonStructure(['data' => ['token', 'refresh_token', 'token_type', 'expires_in', 'user']]);

        $this->assertSame(3600, $res->json('data.expires_in'));
        $this->assertNotSame($res->json('data.token'), $res->json('data.refresh_token'));

        $this->withHeaders($this->bearer($res->json('data.token')))
            ->getJson('/api/v1/me')->assertStatus(200);
    }

    public function test_verify_otp_returns_token_pair(): void
    {
        Mail::fake();

        $this->postJson('/api/v1/auth/register', [
            'name' => 'Budi Santoso',
            'email' => 'budi-pair@example.com',
            'phone' => '081234567801',
            'password' => 'Secret123!',
            'password_confirmation' => 'Secret123!',
        ])->assertStatus(201);

        $sentCode = null;
        Mail::assertQueued(OtpMail::class, function (OtpMail $mail) use (&$sentCode): bool {
            $sentCode = $mail->code;

            return $mail->hasTo('budi-pair@example.com');
        });

        $this->postJson('/api/v1/auth/verify-otp', [
            'email' => 'budi-pair@example.com',
            'code' => $sentCode,
        ])->assertStatus(200)
            ->assertJsonStructure(['data' => ['token', 'refresh_token', 'expires_in', 'user']]);
    }

    public function test_refresh_token_cannot_access_regular_api(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair = $this->loginPair($user);

        $this->withHeaders($this->bearer($pair['refresh']))
            ->getJson('/api/v1/me')
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'TOKEN_ABILITY_MISMATCH');
    }

    public function test_access_token_cannot_refresh(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair = $this->loginPair($user);

        $this->withHeaders($this->bearer($pair['access']))
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'TOKEN_ABILITY_MISMATCH');

        // Sesi tidak rusak oleh percobaan refresh yang salah token.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair['access']))
            ->getJson('/api/v1/me')->assertStatus(200);
    }

    public function test_refresh_rotates_pair_and_marks_old_refresh_token(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair1 = $this->loginPair($user);

        $res = $this->withHeaders($this->bearer($pair1['refresh']))
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(200)
            ->assertJsonStructure(['data' => ['token', 'refresh_token', 'expires_in', 'user']]);

        $pair2 = [
            'access' => $res->json('data.token'),
            'refresh' => $res->json('data.refresh_token'),
        ];
        $this->assertNotSame($pair1['access'], $pair2['access']);
        $this->assertNotSame($pair1['refresh'], $pair2['refresh']);

        // Refresh token lama ditandai sudah dirotasi (baris dipertahankan).
        $oldRefresh = PersonalAccessToken::findToken($pair1['refresh']);
        $this->assertNotNull($oldRefresh);
        $this->assertNotNull($oldRefresh->rotated_at);

        // Pasangan baru berfungsi.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2['access']))
            ->getJson('/api/v1/me')->assertStatus(200);

        // Rotasi kedua dengan refresh token baru juga berfungsi.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2['refresh']))
            ->postJson('/api/v1/auth/refresh')->assertStatus(200);
    }

    public function test_refresh_reuse_revokes_all_tokens(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair1 = $this->loginPair($user);

        $res = $this->withHeaders($this->bearer($pair1['refresh']))
            ->postJson('/api/v1/auth/refresh')->assertStatus(200);
        $pair2Access = $res->json('data.token');
        $pair2Refresh = $res->json('data.refresh_token');

        Log::spy();

        // Pakai ulang refresh token lama yang sudah dirotasi.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair1['refresh']))
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'INVALID_REFRESH_TOKEN');

        Log::shouldHaveReceived('warning')
            ->with('auth.refresh_reuse_detected', Mockery::type('array'));

        // Semua token pengguna dicabut, termasuk pasangan terbaru.
        $this->assertSame(0, $user->tokens()->count());

        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2Access))
            ->getJson('/api/v1/me')->assertStatus(401);

        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2Refresh))
            ->postJson('/api/v1/auth/refresh')->assertStatus(401);
    }

    public function test_expired_access_token_is_rejected_but_refresh_still_works(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair = $this->loginPair($user);

        // Paksa access token kedaluwarsa.
        PersonalAccessToken::findToken($pair['access'])
            ->forceFill(['expires_at' => now()->subMinute()])->save();

        $this->withHeaders($this->bearer($pair['access']))
            ->getJson('/api/v1/me')->assertStatus(401);

        $this->app->make('auth')->forgetGuards();
        $res = $this->withHeaders($this->bearer($pair['refresh']))
            ->postJson('/api/v1/auth/refresh')->assertStatus(200);

        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($res->json('data.token')))
            ->getJson('/api/v1/me')->assertStatus(200);
    }

    public function test_expired_refresh_token_is_rejected(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair = $this->loginPair($user);

        PersonalAccessToken::findToken($pair['refresh'])
            ->forceFill(['expires_at' => now()->subMinute()])->save();

        $this->withHeaders($this->bearer($pair['refresh']))
            ->postJson('/api/v1/auth/refresh')
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'INVALID_REFRESH_TOKEN');

        // Refresh kedaluwarsa bukan reuse: token lain tidak dicabut.
        $this->assertGreaterThan(0, $user->tokens()->count());
    }

    public function test_logout_revokes_both_tokens_of_the_session(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair1 = $this->loginPair($user);
        $pair2 = $this->loginPair($user);

        $this->withHeaders($this->bearer($pair1['access']))
            ->postJson('/api/v1/auth/logout')->assertStatus(200);

        // Access token sesi 1 mati.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair1['access']))
            ->getJson('/api/v1/me')->assertStatus(401);

        // Refresh token sesi 1 juga mati (tidak bisa menghidupkan sesi).
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair1['refresh']))
            ->postJson('/api/v1/auth/refresh')->assertStatus(401);

        // Sesi lain (perangkat lain) tidak terpengaruh.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2['access']))
            ->getJson('/api/v1/me')->assertStatus(200);
    }

    public function test_password_change_keeps_current_pair_and_revokes_others(): void
    {
        $user = User::factory()->create(['password' => 'Secret123!']);
        $pair1 = $this->loginPair($user);
        $pair2 = $this->loginPair($user);

        $this->withHeaders($this->bearer($pair1['access']))
            ->putJson('/api/v1/me/password', [
                'current_password' => 'Secret123!',
                'password' => 'NewSecret123!',
                'password_confirmation' => 'NewSecret123!',
            ])->assertStatus(200);

        // Pasangan sesi saat ini tetap hidup (access + refresh).
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair1['access']))
            ->getJson('/api/v1/me')->assertStatus(200);

        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair1['refresh']))
            ->postJson('/api/v1/auth/refresh')->assertStatus(200);

        // Pasangan sesi lain dicabut.
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($this->bearer($pair2['access']))
            ->getJson('/api/v1/me')->assertStatus(401);
    }

    public function test_refresh_without_token_is_rejected(): void
    {
        $this->postJson('/api/v1/auth/refresh')
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'INVALID_REFRESH_TOKEN');
    }
}
