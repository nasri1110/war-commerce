<?php

namespace Tests\Feature;

use App\Enums\WarCheckoutMode;
use App\Models\User;
use App\Models\WarEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

class LoadTestSeedCommandTest extends TestCase
{
    use RefreshDatabase;

    private string $outputPath;

    protected function setUp(): void
    {
        parent::setUp();
        $this->outputPath = storage_path('app/loadtest/test-users.json');
    }

    protected function tearDown(): void
    {
        File::delete($this->outputPath);
        parent::tearDown();
    }

    public function test_seed_creates_verified_buyers_events_and_token_file(): void
    {
        $this->artisan('loadtest:seed', [
            '--users' => 3,
            '--stock' => 10,
            '--output' => $this->outputPath,
        ])->assertExitCode(0);

        $direct = WarEvent::query()->where('slug', 'loadtest-direct')->firstOrFail();
        $approval = WarEvent::query()->where('slug', 'loadtest-approval')->firstOrFail();
        $this->assertSame(WarCheckoutMode::Direct, $direct->checkout_mode);
        $this->assertSame(WarCheckoutMode::Approval, $approval->checkout_mode);
        $this->assertSame(10, $direct->items()->firstOrFail()->remaining_stock);
        $this->assertSame(10, $approval->items()->firstOrFail()->remaining_stock);

        $buyers = User::query()->where('email', 'like', 'loadtest+%@wardrop.test')->get();
        $this->assertCount(3, $buyers);
        $this->assertTrue($buyers->every(fn (User $u): bool => $u->email_verified_at !== null && $u->is_active));

        $payload = json_decode(File::get($this->outputPath), true);
        $this->assertCount(3, $payload['users']);
        $this->assertNotEmpty($payload['users'][0]['token']);
        $this->assertNotEmpty($payload['users'][0]['address_id']);
        $this->assertNotEmpty($payload['admin']['token']);
        $this->assertSame('loadtest-direct', $payload['events']['direct']['slug']);
        $this->assertSame('loadtest-approval', $payload['events']['approval']['slug']);
    }

    public function test_seed_is_idempotent_and_resets_stock(): void
    {
        $this->artisan('loadtest:seed', ['--users' => 2, '--stock' => 5, '--output' => $this->outputPath])
            ->assertExitCode(0);

        // Simulasikan stok terpakai run sebelumnya.
        WarEvent::query()->where('slug', 'loadtest-direct')->firstOrFail()
            ->items()->update(['remaining_stock' => 0]);

        $this->artisan('loadtest:seed', ['--users' => 2, '--stock' => 5, '--output' => $this->outputPath])
            ->assertExitCode(0);

        $this->assertSame(2, User::query()->where('email', 'like', 'loadtest+%@wardrop.test')->count());
        $this->assertSame(
            5,
            WarEvent::query()->where('slug', 'loadtest-direct')->firstOrFail()->items()->firstOrFail()->remaining_stock,
        );
    }

    public function test_verify_passes_with_no_oversell_and_fails_when_stock_inconsistent(): void
    {
        $this->artisan('loadtest:seed', ['--users' => 2, '--stock' => 10, '--output' => $this->outputPath])
            ->assertExitCode(0);

        $this->artisan('loadtest:verify', ['--mode' => 'both'])->assertExitCode(0);

        // Stok berkurang tanpa order pemegang stok = tidak konsisten.
        WarEvent::query()->where('slug', 'loadtest-direct')->firstOrFail()
            ->items()->update(['remaining_stock' => 9]);

        $this->artisan('loadtest:verify', ['--mode' => 'direct'])->assertExitCode(1);
    }
}
