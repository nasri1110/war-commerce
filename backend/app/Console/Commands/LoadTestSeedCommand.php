<?php

namespace App\Console\Commands;

use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Cart;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\WarStockService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Throwable;

/**
 * Persiapan load test war (HANYA local/testing).
 *
 * Membuat event war khusus loadtest (mode direct + mode approval, stok
 * terbatas) dan N buyer terverifikasi lengkap dengan alamat, keranjang
 * opsional, dan token Sanctum. Hasilnya ditulis sebagai JSON yang dibaca
 * skenario k6 di folder loadtest/ repo.
 *
 * Idempoten: dijalankan ulang akan menghapus order/keranjang/token
 * loadtest sebelumnya dan me-reset stok event loadtest ke nilai --stock,
 * sehingga setiap run k6 mulai dari keadaan bersih yang sama.
 *
 * Register+OTP via API sengaja TIDAK dipakai untuk load test: alur OTP
 * bergantung pada email dan rate limiter auth, sehingga rapuh dan lambat
 * untuk ribuan VU. Command ini adalah jalur yang andal.
 */
class LoadTestSeedCommand extends Command
{
    protected $signature = 'loadtest:seed
        {--users=500 : Jumlah buyer loadtest yang dibuat}
        {--stock=10 : Stok war per event loadtest}
        {--mode=both : Event yang dibuat: direct, approval, atau both}
        {--prefill-cart=none : Isi keranjang tiap buyer: none, direct, atau approval}
        {--output= : Path file JSON hasil (default storage/app/loadtest/users.json)}';

    protected $description = 'Seed buyer + event war khusus load test (hanya local/testing) dan tulis file token untuk k6';

    public const EMAIL_DOMAIN = 'wardrop.test';

    public const PASSWORD = 'Password123!';

    public function handle(WarStockService $warStock): int
    {
        if (! app()->environment(['local', 'testing'])) {
            $this->error('loadtest:seed hanya boleh dijalankan di environment local/testing.');

            return self::FAILURE;
        }

        $userCount = max(1, (int) $this->option('users'));
        $stock = max(1, (int) $this->option('stock'));
        $mode = strtolower((string) $this->option('mode'));
        $prefill = strtolower((string) $this->option('prefill-cart'));

        if (! in_array($mode, ['direct', 'approval', 'both'], true)) {
            $this->error('--mode harus direct, approval, atau both.');

            return self::FAILURE;
        }

        if (! in_array($prefill, ['none', 'direct', 'approval'], true)) {
            $this->error('--prefill-cart harus none, direct, atau approval.');

            return self::FAILURE;
        }

        $output = (string) ($this->option('output') ?: storage_path('app/loadtest/users.json'));

        $this->info("Menyiapkan loadtest: {$userCount} buyer, stok {$stock}/event, mode {$mode}, prefill {$prefill}.");

        [$directEvent, $approvalEvent] = $this->seedEvents($mode, $stock);

        // Bersihkan sisa run sebelumnya agar stok/antrean mulai dari nol.
        $this->resetPreviousRuns($directEvent, $approvalEvent);

        $admin = $this->seedAdmin();
        $users = $this->seedBuyers($userCount, $prefill, $directEvent, $approvalEvent);

        foreach (array_filter([$directEvent, $approvalEvent]) as $event) {
            try {
                $warStock->syncEventToRedis($event);
            } catch (Throwable) {
                // Redis offline (mis. VM tanpa Redis): gate nonaktif atau
                // key dibuat lazy saat checkout pertama. Bukan kegagalan seed.
                $this->warn("Sync Redis untuk event {$event->slug} dilewati (Redis tidak tersedia).");
            }
        }

        $payload = [
            'generated_at' => now()->toISOString(),
            'stock_per_event' => $stock,
            'prefill_cart' => $prefill,
            'events' => array_filter([
                'direct' => $directEvent ? $this->eventPayload($directEvent) : null,
                'approval' => $approvalEvent ? $this->eventPayload($approvalEvent) : null,
            ]),
            'admin' => [
                'id' => $admin['user']->id,
                'email' => $admin['user']->email,
                'token' => $admin['token'],
            ],
            'users' => $users,
        ];

        $directory = dirname($output);
        if (! is_dir($directory)) {
            mkdir($directory, 0775, true);
        }
        file_put_contents($output, json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES).PHP_EOL);

        $this->info("Selesai. {$userCount} buyer + token ditulis ke {$output}");
        $this->line('Jalankan k6 dari root repo, contoh:');
        $this->line('  MODE=direct VUS=500 k6 run loadtest/war-burst.js');
        $this->line('  MODE=approval VUS=500 k6 run loadtest/war-burst.js');

        return self::SUCCESS;
    }

    /**
     * @return array{0: ?WarEvent, 1: ?WarEvent}
     */
    private function seedEvents(string $mode, int $stock): array
    {
        $category = Category::query()->updateOrCreate(
            ['slug' => 'loadtest'],
            ['name' => 'Loadtest'],
        );

        $product = Product::query()->updateOrCreate(
            ['slug' => 'loadtest-war-product'],
            [
                'category_id' => $category->id,
                'name' => 'Produk War Loadtest',
                'description' => 'Produk khusus load test war. Bukan katalog jualan.',
                'thumbnail_url' => 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&q=80',
                'is_active' => true,
            ],
        );

        $makeVariant = fn (string $sku, string $name) => $product->variants()->updateOrCreate(
            ['sku' => $sku],
            ['name' => $name, 'price' => 150000, 'weight_gram' => 500, 'stock_regular' => 100000, 'is_active' => true],
        );

        $directEvent = null;
        $approvalEvent = null;

        if ($mode === 'direct' || $mode === 'both') {
            $directEvent = WarEvent::query()->updateOrCreate(
                ['slug' => 'loadtest-direct'],
                [
                    'title' => 'Loadtest War Direct',
                    'description' => 'Event load test mode direct (charge langsung).',
                    'start_at' => now()->subMinutes(5),
                    'end_at' => now()->addHours(4),
                    'allow_cod' => false,
                    'checkout_mode' => WarCheckoutMode::Direct,
                    'payment_timeout_minutes' => 15,
                    'status' => WarEventStatus::Active,
                ],
            );
            $directEvent->items()->updateOrCreate(
                ['product_variant_id' => $makeVariant('LOADTEST-DIRECT', 'Loadtest Direct / All Size')->id],
                ['war_price' => 99000, 'allocated_stock' => $stock, 'remaining_stock' => $stock, 'max_qty_per_user' => 1],
            );
        }

        if ($mode === 'approval' || $mode === 'both') {
            $approvalEvent = WarEvent::query()->updateOrCreate(
                ['slug' => 'loadtest-approval'],
                [
                    'title' => 'Loadtest War Approval',
                    'description' => 'Event load test mode persetujuan admin (antrean FIFO).',
                    'start_at' => now()->subMinutes(5),
                    'end_at' => now()->addHours(4),
                    'allow_cod' => false,
                    'checkout_mode' => WarCheckoutMode::Approval,
                    'payment_timeout_minutes' => 15,
                    'status' => WarEventStatus::Active,
                ],
            );
            $approvalEvent->items()->updateOrCreate(
                ['product_variant_id' => $makeVariant('LOADTEST-APPROVAL', 'Loadtest Approval / All Size')->id],
                ['war_price' => 99000, 'allocated_stock' => $stock, 'remaining_stock' => $stock, 'max_qty_per_user' => 1],
            );
        }

        return [$directEvent?->fresh('items'), $approvalEvent?->fresh('items')];
    }

    private function resetPreviousRuns(?WarEvent $directEvent, ?WarEvent $approvalEvent): void
    {
        $eventIds = array_filter([$directEvent?->id, $approvalEvent?->id]);

        DB::transaction(function () use ($eventIds): void {
            if ($eventIds !== []) {
                // Order loadtest run sebelumnya (items + payments ikut cascade).
                Order::query()->whereIn('war_event_id', $eventIds)->delete();
            }

            $loadtestUserIds = User::query()
                ->where('email', 'like', 'loadtest+%@'.self::EMAIL_DOMAIN)
                ->pluck('id');

            if ($loadtestUserIds->isNotEmpty()) {
                Order::query()->whereIn('user_id', $loadtestUserIds)->delete();
                Cart::query()->whereIn('user_id', $loadtestUserIds)->delete();
                DB::table('personal_access_tokens')
                    ->where('tokenable_type', User::class)
                    ->whereIn('tokenable_id', $loadtestUserIds)
                    ->delete();
            }
        });
    }

    /**
     * @return array{user: User, token: string}
     */
    private function seedAdmin(): array
    {
        $admin = User::query()->updateOrCreate(
            ['email' => 'loadtest-admin@'.self::EMAIL_DOMAIN],
            [
                'name' => 'Admin Loadtest',
                'phone' => '6281999999999',
                'password' => self::PASSWORD,
                'role' => UserRole::Admin,
                'email_verified_at' => now(),
                'phone_verified_at' => now(),
                'is_active' => true,
            ],
        );
        $admin->tokens()->where('name', 'loadtest')->delete();

        return ['user' => $admin, 'token' => $admin->createToken('loadtest')->plainTextToken];
    }

    /**
     * @return list<array{id: int, email: string, token: string, address_id: int}>
     */
    private function seedBuyers(int $count, string $prefill, ?WarEvent $directEvent, ?WarEvent $approvalEvent): array
    {
        $passwordHash = Hash::make(self::PASSWORD);
        $users = [];
        $bar = $this->output->createProgressBar($count);
        $bar->start();

        $prefillItem = match ($prefill) {
            'direct' => $directEvent?->items->first(),
            'approval' => $approvalEvent?->items->first(),
            default => null,
        };

        foreach (range(1, $count) as $i) {
            $user = User::query()->updateOrCreate(
                ['email' => "loadtest+{$i}@".self::EMAIL_DOMAIN],
                [
                    'name' => "Buyer Loadtest {$i}",
                    // Nomor unik per buyer (kolom phone unique), format 62...
                    'phone' => '62819'.str_pad((string) $i, 8, '0', STR_PAD_LEFT),
                    'password' => $passwordHash,
                    'role' => UserRole::User,
                    'email_verified_at' => now(),
                    'phone_verified_at' => now(),
                    'is_active' => true,
                ],
            );

            $address = $user->addresses()->firstOrCreate(
                ['label' => 'Loadtest'],
                [
                    'recipient_name' => $user->name,
                    'phone' => $user->phone,
                    'province' => 'DKI Jakarta',
                    'city' => 'Jakarta Selatan',
                    'district' => 'Kebayoran Baru',
                    'postal_code' => '12110',
                    'full_address' => 'Jl. Loadtest No. 1',
                    'is_default' => true,
                ],
            );

            $cart = Cart::query()->firstOrCreate(['user_id' => $user->id]);
            $cart->items()->delete();
            if ($prefillItem !== null) {
                $cart->items()->create([
                    'product_variant_id' => $prefillItem->product_variant_id,
                    'war_event_item_id' => $prefillItem->id,
                    'qty' => 1,
                ]);
            }

            $users[] = [
                'id' => $user->id,
                'email' => $user->email,
                'token' => $user->createToken('loadtest')->plainTextToken,
                'address_id' => $address->id,
            ];
            $bar->advance();
        }

        $bar->finish();
        $this->newLine();

        return $users;
    }

    /**
     * @return array<string, mixed>
     */
    private function eventPayload(WarEvent $event): array
    {
        $item = $event->items->first();

        return [
            'id' => $event->id,
            'slug' => $event->slug,
            'checkout_mode' => $event->checkout_mode->value,
            'item_id' => $item?->id,
            'variant_id' => $item?->product_variant_id,
            'allocated_stock' => $item?->allocated_stock,
            'remaining_stock' => $item?->remaining_stock,
        ];
    }
}
