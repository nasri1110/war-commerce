<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdminDashboardTest extends TestCase
{
    use RefreshDatabase;

    private function makeOrder(User $buyer, OrderStatus $status, int $total, ?CarbonImmutable $paidAt = null): Order
    {
        return Order::create([
            'order_number' => 'WD-DASH-'.Str::upper(Str::random(8)),
            'user_id' => $buyer->id,
            'shipping_address_snapshot' => ['recipient_name' => $buyer->name],
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'shipping_cost' => 0,
            'subtotal' => $total,
            'service_fee' => 0,
            'discount_amount' => 0,
            'total_amount' => $total,
            'payment_method' => PaymentMethod::Qris,
            'status' => $status,
            'paid_at' => $paidAt,
        ]);
    }

    public function test_admin_dashboard_returns_kpi_series_queue_and_recent_orders(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['role' => UserRole::User, 'name' => 'Pembeli Uji']);
        $category = Category::create(['name' => 'Streetwear', 'slug' => 'streetwear']);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Hoodie Uji',
            'slug' => 'hoodie-uji',
            'is_active' => true,
        ]);
        $product->variants()->create([
            'sku' => 'DASH-1',
            'name' => 'Size L',
            'price' => 150000,
            'weight_gram' => 300,
            'stock_regular' => 2,
            'is_active' => true,
        ]);

        $nowJakarta = CarbonImmutable::now('Asia/Jakarta');
        $this->makeOrder($buyer, OrderStatus::Paid, 150000, $nowJakarta->setTimezone('UTC'));
        $this->makeOrder($buyer, OrderStatus::Completed, 100000, $nowJakarta->subDays(2)->setTimezone('UTC'));
        $this->makeOrder($buyer, OrderStatus::PendingApproval, 200000);
        $pending = $this->makeOrder($buyer, OrderStatus::PendingPayment, 120000);
        $pending->update(['manual_proof_status' => 'pending']);

        WarEvent::create([
            'title' => 'Rilis Uji',
            'slug' => 'rilis-uji',
            'start_at' => now()->subHour(),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'checkout_mode' => WarCheckoutMode::Approval,
            'status' => WarEventStatus::Active,
        ]);

        $response = $this->actingAs($admin)->getJson('/api/v1/admin/dashboard');

        $response->assertOk()
            ->assertJsonPath('data.kpi.revenue_today', 150000)
            ->assertJsonPath('data.kpi.paid_orders_today', 1)
            ->assertJsonPath('data.kpi.orders_today', 4)
            ->assertJsonPath('data.kpi.revenue_14_days', 250000)
            ->assertJsonPath('data.kpi.active_products', 1)
            ->assertJsonPath('data.kpi.categories', 1)
            ->assertJsonPath('data.kpi.customers', 1)
            ->assertJsonPath('data.action_queue.pending_approval', 1)
            ->assertJsonPath('data.action_queue.pending_payment', 1)
            ->assertJsonPath('data.action_queue.manual_proof_pending', 1)
            ->assertJsonPath('data.action_queue.paid_to_process', 1)
            ->assertJsonPath('data.action_queue.low_stock_variants', 1)
            ->assertJsonPath('data.low_stock.0.sku', 'DASH-1')
            ->assertJsonPath('data.war_events.0.title', 'Rilis Uji')
            ->assertJsonPath('data.war_events.0.is_live', true)
            ->assertJsonPath('data.recent_orders.0.customer_name', 'Pembeli Uji');

        $series = $response->json('data.sales_series');
        $this->assertCount(14, $series);
        $this->assertSame($nowJakarta->toDateString(), $series[13]['date']);
        $this->assertSame(150000, $series[13]['revenue']);
        $this->assertSame(100000, $series[11]['revenue']);
    }

    public function test_guest_and_buyer_cannot_access_admin_dashboard(): void
    {
        $buyer = User::factory()->create(['role' => UserRole::User]);

        $this->getJson('/api/v1/admin/dashboard')->assertStatus(401);
        $this->actingAs($buyer)->getJson('/api/v1/admin/dashboard')->assertStatus(403);
    }
}
