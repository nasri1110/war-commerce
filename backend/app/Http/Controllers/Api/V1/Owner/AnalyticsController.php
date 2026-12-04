<?php

namespace App\Http\Controllers\Api\V1\Owner;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\User;
use App\Models\WarEvent;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class AnalyticsController extends Controller
{
    use ApiResponse;

    public function index(): JsonResponse
    {
        $paidStatuses = [
            OrderStatus::Paid->value,
            OrderStatus::Processing->value,
            OrderStatus::Shipped->value,
            OrderStatus::Completed->value,
        ];

        $totalOrders = Order::query()->count();
        $paidOrders = Order::query()->whereIn('status', $paidStatuses)->count();
        $expiredOrders = Order::query()->where('status', OrderStatus::Expired->value)->count();
        $cancelledOrders = Order::query()->where('status', OrderStatus::Cancelled->value)->count();

        $paidRevenue = (int) Order::query()->whereIn('status', $paidStatuses)->sum('total_amount');
        $pendingRevenue = (int) Order::query()->where('status', OrderStatus::PendingPayment->value)->sum('total_amount');

        $paymentBreakdown = Order::query()
            ->select('payment_method', DB::raw('COUNT(*) as total_orders'), DB::raw('SUM(total_amount) as total_amount'))
            ->whereIn('status', $paidStatuses)
            ->groupBy('payment_method')
            ->get();

        $warPerformance = WarEvent::query()
            ->withCount('items')
            ->withCount([
                'items as total_allocated_stock' => fn ($q) => $q->select(DB::raw('COALESCE(SUM(allocated_stock), 0)')),
                'items as total_remaining_stock' => fn ($q) => $q->select(DB::raw('COALESCE(SUM(remaining_stock), 0)')),
            ])
            ->latest('id')
            ->limit(10)
            ->get();

        return $this->success([
            'summary' => [
                'registered_customers' => User::query()->where('role', UserRole::User->value)->count(),
                'total_orders' => $totalOrders,
                'paid_orders' => $paidOrders,
                'expired_orders' => $expiredOrders,
                'cancelled_orders' => $cancelledOrders,
                'conversion_rate_percent' => $totalOrders > 0 ? round(($paidOrders / $totalOrders) * 100, 1) : 0,
                'paid_revenue' => $paidRevenue,
                'pending_revenue' => $pendingRevenue,
            ],
            'payment_breakdown' => $paymentBreakdown,
            'war_events' => $warPerformance,
        ]);
    }
}
