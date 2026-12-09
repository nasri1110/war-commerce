<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Enums\WarEventStatus;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\WarEvent;
use App\Services\StoreSettingService;
use App\Traits\ApiResponse;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;

/**
 * Ringkasan operasional panel admin: KPI hari ini, grafik penjualan
 * 14 hari, antrean yang butuh tindakan, stok menipis, rilis war, dan
 * pesanan terbaru dalam satu respons agar dashboard cukup satu request.
 *
 * Hari bisnis memakai Asia/Jakarta (toko dan pembeli di Indonesia),
 * sedangkan timestamp tersimpan UTC — batas hari dikonversi ke UTC
 * sebelum dipakai query.
 */
class DashboardController extends Controller
{
    use ApiResponse;

    private const TIMEZONE = 'Asia/Jakarta';

    public function __construct(private readonly StoreSettingService $settings) {}

    public function index(): JsonResponse
    {
        $paidStatuses = [
            OrderStatus::Paid->value,
            OrderStatus::Processing->value,
            OrderStatus::Shipped->value,
            OrderStatus::Completed->value,
        ];

        $todayStartJakarta = CarbonImmutable::now(self::TIMEZONE)->startOfDay();
        $todayStartUtc = $todayStartJakarta->setTimezone('UTC');
        $tomorrowStartUtc = $todayStartJakarta->addDay()->setTimezone('UTC');
        $seriesStartJakarta = $todayStartJakarta->subDays(13);
        $seriesStartUtc = $seriesStartJakarta->setTimezone('UTC');

        // Grafik 14 hari: omzet diakui saat pesanan lunas (paid_at),
        // konsisten dengan definisi omzet terkonfirmasi analitik owner.
        // Pengelompokan per hari Jakarta dilakukan di PHP agar portabel
        // antara SQLite (test) dan PostgreSQL (produksi).
        $series = [];
        for ($i = 0; $i < 14; $i++) {
            $day = $seriesStartJakarta->addDays($i);
            $series[$day->toDateString()] = [
                'date' => $day->toDateString(),
                'revenue' => 0,
                'orders' => 0,
            ];
        }

        Order::query()
            ->whereIn('status', $paidStatuses)
            ->whereNotNull('paid_at')
            ->where('paid_at', '>=', $seriesStartUtc)
            ->where('paid_at', '<', $tomorrowStartUtc)
            ->get(['paid_at', 'total_amount'])
            ->each(function (Order $order) use (&$series): void {
                $key = $order->paid_at->copy()->setTimezone(self::TIMEZONE)->toDateString();
                if (isset($series[$key])) {
                    $series[$key]['revenue'] += (int) $order->total_amount;
                    $series[$key]['orders']++;
                }
            });

        $threshold = (int) $this->settings->get('low_stock_threshold', 5);
        $lowStockQuery = ProductVariant::query()
            ->where('is_active', true)
            ->where('stock_regular', '<=', $threshold)
            ->whereHas('product', fn ($q) => $q->where('is_active', true));

        $now = now();
        $warEvents = WarEvent::query()
            ->whereIn('status', [WarEventStatus::Active->value, WarEventStatus::Scheduled->value])
            ->where('end_at', '>=', $now)
            ->orderBy('start_at')
            ->limit(3)
            ->get(['id', 'title', 'slug', 'start_at', 'end_at', 'status', 'checkout_mode'])
            ->map(fn (WarEvent $event): array => [
                'id' => $event->id,
                'title' => $event->title,
                'slug' => $event->slug,
                'start_at' => $event->start_at->toIso8601String(),
                'end_at' => $event->end_at->toIso8601String(),
                'status' => $event->status->value,
                'checkout_mode' => $event->checkout_mode->value,
                'is_live' => $event->isLiveNow(),
            ]);

        return $this->success([
            'kpi' => [
                'revenue_today' => $series[$todayStartJakarta->toDateString()]['revenue'],
                'paid_orders_today' => $series[$todayStartJakarta->toDateString()]['orders'],
                'orders_today' => Order::query()
                    ->where('created_at', '>=', $todayStartUtc)
                    ->where('created_at', '<', $tomorrowStartUtc)
                    ->count(),
                'revenue_14_days' => array_sum(array_column($series, 'revenue')),
                'active_products' => Product::query()->where('is_active', true)->count(),
                'categories' => Category::query()->count(),
                'customers' => User::query()->where('role', UserRole::User->value)->count(),
            ],
            'sales_series' => array_values($series),
            'action_queue' => [
                'pending_approval' => Order::query()->where('status', OrderStatus::PendingApproval->value)->count(),
                'pending_payment' => Order::query()->where('status', OrderStatus::PendingPayment->value)->count(),
                'manual_proof_pending' => Order::query()
                    ->where('status', OrderStatus::PendingPayment->value)
                    ->where('manual_proof_status', 'pending')
                    ->count(),
                'paid_to_process' => Order::query()->where('status', OrderStatus::Paid->value)->count(),
                'processing' => Order::query()->where('status', OrderStatus::Processing->value)->count(),
                'low_stock_variants' => (clone $lowStockQuery)->count(),
                'low_stock_threshold' => $threshold,
            ],
            'low_stock' => $lowStockQuery
                ->with('product:id,name')
                ->orderBy('stock_regular')
                ->orderBy('id')
                ->limit(5)
                ->get(['id', 'product_id', 'sku', 'name', 'stock_regular'])
                ->map(fn (ProductVariant $variant): array => [
                    'id' => $variant->id,
                    'product_id' => $variant->product_id,
                    'product_name' => $variant->product?->name,
                    'sku' => $variant->sku,
                    'variant_name' => $variant->name,
                    'stock_regular' => $variant->stock_regular,
                ]),
            'war_events' => $warEvents,
            'recent_orders' => Order::query()
                ->with('user:id,name')
                ->latest('id')
                ->limit(5)
                ->get(['id', 'order_number', 'user_id', 'status', 'total_amount', 'created_at'])
                ->map(fn (Order $order): array => [
                    'id' => $order->id,
                    'order_number' => $order->order_number,
                    'customer_name' => $order->user?->name,
                    'status' => $order->status->value,
                    'total_amount' => (int) $order->total_amount,
                    'created_at' => $order->created_at->toIso8601String(),
                ]),
        ]);
    }
}
