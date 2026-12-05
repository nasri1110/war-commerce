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
        //
        // Clean demo catalog for a clothing store. Every demo product
        // is written with updateOrCreate (keyed by slug/SKU) so
        // re-running the seeder repairs existing rows — category,
        // gallery and thumbnail are always reset to a consistent
        // state instead of being left as-is by firstOrCreate.
        $categories = [];
        foreach ([
            'atasan' => 'Atasan',
            'bawahan' => 'Bawahan',
            'outer' => 'Outer',
            'aksesoris' => 'Aksesoris',
            'sneakers' => 'Limited Sneakers',
        ] as $slug => $name) {
            $categories[$slug] = Category::query()->updateOrCreate(['slug' => $slug], ['name' => $name]);
        }

        $catalog = [
            [
                'slug' => 'aero-volt-01-black',
                'category' => 'sneakers',
                'name' => 'Aero Volt 01 Midnight Edition',
                'description' => 'Sneakers edisi terbatas dengan material ripstop ringan dan outsole karbon.',
                'images' => [
                    'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&q=80',
                    'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=800&q=80',
                ],
                'variants' => [
                    ['sku' => 'AV01-BLK-42', 'name' => 'Black / EU 42', 'price' => 450000, 'weight_gram' => 950, 'stock_regular' => 15],
                    ['sku' => 'AV01-BLK-43', 'name' => 'Black / EU 43', 'price' => 450000, 'weight_gram' => 980, 'stock_regular' => 10],
                ],
            ],
            [
                'slug' => 'wardrop-heavy-hoodie',
                'category' => 'outer',
                'name' => 'WarDrop Heavyweight Boxy Hoodie 480gsm',
                'description' => 'Hoodie katun fleece 480gsm dengan bordir timbul eksklusif rilis drop.',
                'images' => [
                    'https://images.unsplash.com/photo-1556821840-3a63f95609a7?w=800&q=80',
                ],
                'variants' => [
                    ['sku' => 'WDH-ASH-M', 'name' => 'Ash Charcoal / M', 'price' => 299000, 'weight_gram' => 720, 'stock_regular' => 20],
                    ['sku' => 'WDH-ASH-L', 'name' => 'Ash Charcoal / L', 'price' => 299000, 'weight_gram' => 750, 'stock_regular' => 25],
                ],
            ],
            [
                'slug' => 'kaos-oversize-essential',
                'category' => 'atasan',
                'name' => 'Kaos Oversize Essential 240gsm',
                'description' => 'Kaos oversize katun combed 240gsm, potongan boxy dengan rib leher tebal.',
                'images' => [
                    'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&q=80',
                    'https://images.unsplash.com/photo-1503341504253-dff4815485f1?w=800&q=80',
                ],
                'variants' => [
                    ['sku' => 'KAOS-OVS-M', 'name' => 'Putih / M', 'price' => 129000, 'weight_gram' => 300, 'stock_regular' => 40],
                    ['sku' => 'KAOS-OVS-L', 'name' => 'Putih / L', 'price' => 129000, 'weight_gram' => 320, 'stock_regular' => 35],
                ],
            ],
            [
                'slug' => 'celana-cargo-utility',
                'category' => 'bawahan',
                'name' => 'Celana Cargo Utility Ripstop',
                'description' => 'Celana cargo ripstop enam saku dengan tali serut di pergelangan kaki.',
                'images' => [
                    'https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?w=800&q=80',
                ],
                'variants' => [
                    ['sku' => 'CARGO-UTL-30', 'name' => 'Olive / 30', 'price' => 219000, 'weight_gram' => 550, 'stock_regular' => 18],
                    ['sku' => 'CARGO-UTL-32', 'name' => 'Olive / 32', 'price' => 219000, 'weight_gram' => 580, 'stock_regular' => 12],
                ],
            ],
            [
                'slug' => 'topi-snapback-wardrop',
                'category' => 'aksesoris',
                'name' => 'Topi Snapback WarDrop Logo',
                'description' => 'Snapback twill premium dengan bordir logo WarDrop dan strap yang bisa diatur.',
                'images' => [
                    'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?w=800&q=80',
                ],
                'variants' => [
                    ['sku' => 'CAP-SNP-BLK', 'name' => 'Hitam / All Size', 'price' => 99000, 'weight_gram' => 150, 'stock_regular' => 50],
                ],
            ],
        ];

        $variantsBySku = [];

        foreach ($catalog as $item) {
            $product = Product::query()->updateOrCreate(
                ['slug' => $item['slug']],
                [
                    'category_id' => $categories[$item['category']]->id,
                    'name' => $item['name'],
                    'description' => $item['description'],
                    // Gallery is the source of truth; thumbnail mirrors
                    // the first gallery image.
                    'thumbnail_url' => $item['images'][0],
                    'is_active' => true,
                ],
            );

            // Reset the gallery to exactly the demo set so reruns
            // cannot leave stale or missing images behind.
            $product->images()->delete();
            foreach ($item['images'] as $index => $url) {
                $product->images()->create(['url' => $url, 'sort_order' => $index]);
            }

            foreach ($item['variants'] as $variant) {
                $variantsBySku[$variant['sku']] = $product->variants()->updateOrCreate(
                    ['sku' => $variant['sku']],
                    [
                        'name' => $variant['name'],
                        'price' => $variant['price'],
                        'weight_gram' => $variant['weight_gram'],
                        'stock_regular' => $variant['stock_regular'],
                        'is_active' => true,
                    ],
                );
            }
        }

        // 4. Live Active War Event + Upcoming Scheduled Event
        // Both reference valid, active, categorized demo products.
        $liveEvent = WarEvent::query()->updateOrCreate(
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

        $liveEvent->items()->updateOrCreate(
            ['product_variant_id' => $variantsBySku['AV01-BLK-42']->id],
            ['war_price' => 299000, 'allocated_stock' => 20, 'remaining_stock' => 20, 'max_qty_per_user' => 1],
        );
        $liveEvent->items()->updateOrCreate(
            ['product_variant_id' => $variantsBySku['WDH-ASH-L']->id],
            ['war_price' => 199000, 'allocated_stock' => 30, 'remaining_stock' => 30, 'max_qty_per_user' => 2],
        );

        $upcomingEvent = WarEvent::query()->updateOrCreate(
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

        $upcomingEvent->items()->updateOrCreate(
            ['product_variant_id' => $variantsBySku['AV01-BLK-43']->id],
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
