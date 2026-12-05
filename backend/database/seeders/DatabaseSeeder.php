<?php

namespace Database\Seeders;

use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Models\Category;
use App\Models\Product;
use App\Models\StoreSetting;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\StoreSettingService;
use App\Services\WarStockService;
use Illuminate\Database\Seeder;
use Throwable;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // 1. Seed Store Settings
        foreach (StoreSettingService::DEFAULTS as $key => $meta) {
            StoreSetting::query()->updateOrCreate(
                ['key' => $key],
                [
                    'value' => $meta['value'],
                    'type' => $meta['type'],
                    'description' => $meta['description'],
                ],
            );
        }

        // Demo accounts, products and events below are for local QA/demo only.
        // Never seed them in production: the demo passwords are public.
        if (! app()->environment(['local', 'testing'])) {
            return;
        }

        // 2. Seed Owner, Admin, and Demo Verified Buyer
        User::query()->updateOrCreate(
            ['email' => 'owner@wardrop.test'],
            [
                'name' => 'Owner WarDrop',
                'phone' => '628110000001',
                'password' => 'Password123!',
                'role' => UserRole::Owner,
                'email_verified_at' => now(),
                'phone_verified_at' => now(),
                'is_active' => true,
            ],
        );

        User::query()->updateOrCreate(
            ['email' => 'admin@wardrop.test'],
            [
                'name' => 'Admin Operasional',
                'phone' => '628110000002',
                'password' => 'Password123!',
                'role' => UserRole::Admin,
                'email_verified_at' => now(),
                'phone_verified_at' => now(),
                'is_active' => true,
            ],
        );

        $buyer = User::query()->updateOrCreate(
            ['email' => 'buyer@wardrop.test'],
            [
                'name' => 'Raka Pembeli',
                'phone' => '6281234567890',
                'password' => 'Password123!',
                'role' => UserRole::User,
                'email_verified_at' => now(),
                'phone_verified_at' => now(),
                'is_active' => true,
            ],
        );

        if ($buyer->addresses()->count() === 0) {
            $buyer->addresses()->create([
                'label' => 'Rumah Utama',
                'recipient_name' => 'Raka Pembeli',
                'phone' => '6281234567890',
                'province' => 'DKI Jakarta',
                'city' => 'Jakarta Selatan',
                'district' => 'Kebayoran Baru',
                'postal_code' => '12110',
                'full_address' => 'Jl. Senopati No. 88, RT 04/RW 02',
                'is_default' => true,
            ]);
        }

        // 3. Categories & Products
        $catSneakers = Category::query()->firstOrCreate(['slug' => 'sneakers'], ['name' => 'Limited Sneakers']);
        $catApparel = Category::query()->firstOrCreate(['slug' => 'streetwear'], ['name' => 'Streetwear Drop']);

        $product1 = Product::query()->firstOrCreate(
            ['slug' => 'aero-volt-01-black'],
            [
                'category_id' => $catSneakers->id,
                'name' => 'Aero Volt 01 Midnight Edition',
                'description' => 'Sneakers edisi terbatas dengan material ripstop ringan dan outsole karbon.',
                'thumbnail_url' => 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&q=80',
                'is_active' => true,
            ],
        );

        // Gallery: first image mirrors thumbnail_url (main image).
        $product1->images()->firstOrCreate(
            ['sort_order' => 0],
            ['url' => 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&q=80'],
        );
        $product1->images()->firstOrCreate(
            ['sort_order' => 1],
            ['url' => 'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=800&q=80'],
        );
        $v1a = $product1->variants()->firstOrCreate(
            ['sku' => 'AV01-BLK-42'],
            ['name' => 'Black / EU 42', 'price' => 450000, 'weight_gram' => 950, 'stock_regular' => 15, 'is_active' => true],
        );
        $v1b = $product1->variants()->firstOrCreate(
            ['sku' => 'AV01-BLK-43'],
            ['name' => 'Black / EU 43', 'price' => 450000, 'weight_gram' => 980, 'stock_regular' => 10, 'is_active' => true],
        );

        $product2 = Product::query()->firstOrCreate(
            ['slug' => 'wardrop-heavy-hoodie'],
            [
                'category_id' => $catApparel->id,
                'name' => 'WarDrop Heavyweight Boxy Hoodie 480gsm',
                'description' => 'Hoodie katun fleece 480gsm dengan bordir timbul eksklusif rilis drop.',
                'thumbnail_url' => 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&q=80',
                'is_active' => true,
            ],
        );

        $product2->images()->firstOrCreate(
            ['sort_order' => 0],
            ['url' => 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&q=80'],
        );

        $v2a = $product2->variants()->firstOrCreate(
            ['sku' => 'WDH-ASH-L'],
            ['name' => 'Ash Charcoal / L', 'price' => 299000, 'weight_gram' => 750, 'stock_regular' => 25, 'is_active' => true],
        );

        // 4. Live Active War Event + Upcoming Scheduled Event
        $liveEvent = WarEvent::query()->firstOrCreate(
            ['slug' => 'midnight-drop-vol-1'],
            [
                'title' => 'Midnight Drop Vol. 1 — Flash War',
                'description' => 'Rebutan stok terbatas harga spesial drop. Wajib lunas dalam 15 menit!',
                'banner_url' => 'https://images.unsplash.com/photo-1556906781-9a412961c28c?w=1200&q=80',
                'start_at' => now()->subMinutes(10),
                'end_at' => now()->addHours(6),
                'allow_cod' => false,
                'payment_timeout_minutes' => 15,
                'status' => WarEventStatus::Active,
            ],
        );

        $liveEvent->items()->firstOrCreate(
            ['product_variant_id' => $v1a->id],
            ['war_price' => 299000, 'allocated_stock' => 20, 'remaining_stock' => 20, 'max_qty_per_user' => 1],
        );
        $liveEvent->items()->firstOrCreate(
            ['product_variant_id' => $v2a->id],
            ['war_price' => 199000, 'allocated_stock' => 30, 'remaining_stock' => 30, 'max_qty_per_user' => 2],
        );

        $upcomingEvent = WarEvent::query()->firstOrCreate(
            ['slug' => 'weekend-vault-drop-2'],
            [
                'title' => 'Weekend Vault Drop Vol. 2',
                'description' => 'Siapkan akun Anda sebelum countdown menyentuh 00:00:00.',
                'banner_url' => 'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=1200&q=80',
                'start_at' => now()->addHours(2),
                'end_at' => now()->addHours(8),
                'allow_cod' => true,
                'payment_timeout_minutes' => 10,
                'status' => WarEventStatus::Scheduled,
            ],
        );

        $upcomingEvent->items()->firstOrCreate(
            ['product_variant_id' => $v1b->id],
            ['war_price' => 315000, 'allocated_stock' => 15, 'remaining_stock' => 15, 'max_qty_per_user' => 1],
        );

        try {
            $warStock = app(WarStockService::class);
            $warStock->syncEventToRedis($liveEvent);
            $warStock->syncEventToRedis($upcomingEvent);
        } catch (Throwable) {
            // Redis may be offline during isolated CLI seeding; counters self-heal lazily on first checkout
        }
    }
}
