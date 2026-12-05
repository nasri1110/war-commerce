<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Services\OrderExportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OrderExportTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_export_csv_with_bom_headers_and_all_rows(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['name' => 'Budi Santoso', 'email' => 'budi@example.test']);

        $this->createOrder($buyer, ['order_number' => 'WD-EXPORT-001']);
        $this->createOrder($buyer, ['order_number' => 'WD-EXPORT-002']);

        $response = $this->actingAs($admin)->get('/api/v1/admin/orders/export');

        $response->assertStatus(200);
        $this->assertStringContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('attachment', (string) $response->headers->get('Content-Disposition'));

        $csv = $response->streamedContent();

        // BOM UTF-8 di awal file.
        $this->assertStringStartsWith("\xEF\xBB\xBF", $csv);

        $lines = array_values(array_filter(explode("\n", trim($csv)), fn (string $line) => trim($line) !== ''));
        $this->assertCount(3, $lines, 'CSV harus berisi 1 baris header + 2 baris order.');

        // BOM menempel pada sel header pertama; lepas dulu sebelum parse.
        $header = str_getcsv(ltrim($lines[0], "\xEF\xBB\xBF"), ',', '"', '');
        $this->assertSame(OrderExportService::HEADERS, $header);

        $this->assertStringContainsString('WD-EXPORT-001', $csv);
        $this->assertStringContainsString('WD-EXPORT-002', $csv);
        $this->assertStringContainsString('Budi Santoso', $csv);
        $this->assertStringContainsString('budi@example.test', $csv);
        // Item digabung "Produk — Varian xQty".
        $this->assertStringContainsString('Kaos Polos — Size L x2', $csv);
        // Alamat ringkas satu baris.
        $this->assertStringContainsString('Jl. Sudirman No. 1, Setiabudi, Jakarta Selatan, DKI Jakarta, 12910', $csv);
    }

    public function test_export_filters_by_status(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();

        $this->createOrder($buyer, ['order_number' => 'WD-PAID-001', 'status' => OrderStatus::Paid]);
        $this->createOrder($buyer, ['order_number' => 'WD-PENDING-001', 'status' => OrderStatus::PendingPayment]);

        $csv = $this->actingAs($admin)
            ->get('/api/v1/admin/orders/export?status=paid')
            ->assertStatus(200)
            ->streamedContent();

        $this->assertStringContainsString('WD-PAID-001', $csv);
        $this->assertStringNotContainsString('WD-PENDING-001', $csv);
    }

    public function test_export_filters_by_date_range(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();

        $inside = $this->createOrder($buyer, ['order_number' => 'WD-IN-RANGE']);
        $outside = $this->createOrder($buyer, ['order_number' => 'WD-OUT-RANGE']);

        Order::query()->whereKey($inside->id)->update(['created_at' => '2026-11-15 10:00:00']);
        Order::query()->whereKey($outside->id)->update(['created_at' => '2026-09-01 10:00:00']);

        $csv = $this->actingAs($admin)
            ->get('/api/v1/admin/orders/export?date_from=2026-11-01&date_to=2026-11-30')
            ->assertStatus(200)
            ->streamedContent();

        $this->assertStringContainsString('WD-IN-RANGE', $csv);
        $this->assertStringNotContainsString('WD-OUT-RANGE', $csv);
    }

    public function test_export_filters_by_search(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyerA = User::factory()->create(['name' => 'Sari Wulandari']);
        $buyerB = User::factory()->create(['name' => 'Joko Prasetyo']);

        $this->createOrder($buyerA, ['order_number' => 'WD-SEARCH-A']);
        $this->createOrder($buyerB, ['order_number' => 'WD-SEARCH-B']);

        $csv = $this->actingAs($admin)
            ->get('/api/v1/admin/orders/export?search='.urlencode('Sari'))
            ->assertStatus(200)
            ->streamedContent();

        $this->assertStringContainsString('WD-SEARCH-A', $csv);
        $this->assertStringNotContainsString('WD-SEARCH-B', $csv);
    }

    public function test_owner_export_sales_statuses_only_includes_paid_orders(): void
    {
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $buyer = User::factory()->create();

        $this->createOrder($buyer, ['order_number' => 'WD-SALES-PAID', 'status' => OrderStatus::Paid]);
        $this->createOrder($buyer, ['order_number' => 'WD-SALES-SHIPPED', 'status' => OrderStatus::Shipped]);
        $this->createOrder($buyer, ['order_number' => 'WD-SALES-PENDING', 'status' => OrderStatus::PendingPayment]);
        $this->createOrder($buyer, ['order_number' => 'WD-SALES-CANCELLED', 'status' => OrderStatus::Cancelled]);

        $csv = $this->actingAs($owner)
            ->get('/api/v1/admin/orders/export?statuses=paid,processing,shipped,completed')
            ->assertStatus(200)
            ->streamedContent();

        $this->assertStringContainsString('WD-SALES-PAID', $csv);
        $this->assertStringContainsString('WD-SALES-SHIPPED', $csv);
        $this->assertStringNotContainsString('WD-SALES-PENDING', $csv);
        $this->assertStringNotContainsString('WD-SALES-CANCELLED', $csv);
    }

    public function test_export_escapes_formula_injection(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['name' => '=SUM(A1:A9)']);

        $this->createOrder($buyer, [
            'order_number' => 'WD-INJECT-001',
            'product_name' => '@2+5+cmd|evil',
        ]);

        $csv = $this->actingAs($admin)
            ->get('/api/v1/admin/orders/export')
            ->assertStatus(200)
            ->streamedContent();

        // Sel berbahaya diberi awalan apostrof...
        $this->assertStringContainsString("'=SUM(A1:A9)", $csv);
        $this->assertStringContainsString("'@2+5+cmd|evil", $csv);
        // ...dan tidak pernah muncul sebagai awal sel mentah.
        $this->assertStringNotContainsString(',=SUM', $csv);
        $this->assertStringNotContainsString('"=SUM', $csv);
    }

    public function test_sanitize_cell_covers_all_dangerous_prefixes(): void
    {
        $this->assertSame("'=1+1", OrderExportService::sanitizeCell('=1+1'));
        $this->assertSame("'+1+1", OrderExportService::sanitizeCell('+1+1'));
        $this->assertSame("'-1+1", OrderExportService::sanitizeCell('-1+1'));
        $this->assertSame("'@SUM(A1)", OrderExportService::sanitizeCell('@SUM(A1)'));
        $this->assertSame("'\t=1+1", OrderExportService::sanitizeCell("\t=1+1"));
        $this->assertSame("'\r=1+1", OrderExportService::sanitizeCell("\r=1+1"));
        $this->assertSame("' =1+1", OrderExportService::sanitizeCell(' =1+1'));
        // Teks normal dan angka tidak diubah.
        $this->assertSame('Budi Santoso', OrderExportService::sanitizeCell('Budi Santoso'));
        $this->assertSame('200000', OrderExportService::sanitizeCell(200000));
        $this->assertSame('', OrderExportService::sanitizeCell(null));
    }

    public function test_guest_cannot_export(): void
    {
        $this->getJson('/api/v1/admin/orders/export')->assertStatus(401);
    }

    public function test_buyer_cannot_export(): void
    {
        $buyer = User::factory()->create();

        $this->actingAs($buyer)
            ->getJson('/api/v1/admin/orders/export')
            ->assertStatus(403);
    }

    public function test_export_rejects_range_over_one_year(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/orders/export?date_from=2024-01-01&date_to=2026-01-02')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'EXPORT_RANGE_TOO_LARGE');
    }

    public function test_export_rejects_from_after_to(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/orders/export?date_from=2026-12-31&date_to=2026-01-01')
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'INVALID_EXPORT_DATE_RANGE');
    }

    public function test_export_rejects_invalid_date_format(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/orders/export?date_from=31-12-2026')
            ->assertStatus(422);
    }

    public function test_export_records_audit_log_with_filters_and_row_count(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create();

        $this->createOrder($buyer, ['order_number' => 'WD-AUDIT-001', 'status' => OrderStatus::Paid]);
        $this->createOrder($buyer, ['order_number' => 'WD-AUDIT-002', 'status' => OrderStatus::Paid]);
        $this->createOrder($buyer, ['order_number' => 'WD-AUDIT-003', 'status' => OrderStatus::PendingPayment]);

        $this->actingAs($admin)
            ->get('/api/v1/admin/orders/export?status=paid&date_from=2026-01-01&date_to=2026-12-31')
            ->assertStatus(200);

        $log = \App\Models\AuditLog::query()->where('action', 'order.exported')->first();
        $this->assertNotNull($log);
        $this->assertSame($admin->id, $log->actor_id);
        $this->assertSame(2, $log->new_values['rows']);
        $this->assertSame('paid', $log->new_values['filters']['status']);
        $this->assertSame('2026-01-01', $log->new_values['filters']['date_from']);
        $this->assertSame('2026-12-31', $log->new_values['filters']['date_to']);
    }

    public function test_admin_order_list_supports_search_and_date_filters(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $buyer = User::factory()->create(['name' => 'Sari Wulandari']);

        $inside = $this->createOrder($buyer, ['order_number' => 'WD-LIST-IN']);
        $outside = $this->createOrder($buyer, ['order_number' => 'WD-LIST-OUT']);

        Order::query()->whereKey($inside->id)->update(['created_at' => '2026-11-15 10:00:00']);
        Order::query()->whereKey($outside->id)->update(['created_at' => '2026-09-01 10:00:00']);

        $response = $this->actingAs($admin)
            ->getJson('/api/v1/admin/orders?search=Sari&date_from=2026-11-01&date_to=2026-11-30')
            ->assertStatus(200);

        $numbers = collect($response->json('data.data'))->pluck('order_number')->all();
        $this->assertSame(['WD-LIST-IN'], $numbers);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function createOrder(User $buyer, array $overrides = []): Order
    {
        $product = Product::create([
            'name' => $overrides['product_name'] ?? 'Kaos Polos',
            'slug' => 'produk-export-'.uniqid(),
            'is_active' => true,
        ]);

        $variant = $product->variants()->create([
            'sku' => 'EXP-'.uniqid(),
            'name' => 'Size L',
            'price' => 100000,
            'weight_gram' => 300,
            'stock_regular' => 50,
            'is_active' => true,
        ]);

        $order = Order::create([
            'order_number' => $overrides['order_number'] ?? 'WD-EXPORT-'.uniqid(),
            'user_id' => $buyer->id,
            'shipping_address_snapshot' => [
                'recipient_name' => $buyer->name,
                'phone' => $buyer->phone,
                'province' => 'DKI Jakarta',
                'city' => 'Jakarta Selatan',
                'district' => 'Setiabudi',
                'postal_code' => '12910',
                'full_address' => 'Jl. Sudirman No. 1',
            ],
            'courier_code' => 'jne',
            'courier_service' => 'REG',
            'shipping_cost' => 10000,
            'subtotal' => 200000,
            'service_fee' => 0,
            'discount_amount' => 0,
            'total_amount' => 210000,
            'payment_method' => $overrides['payment_method'] ?? PaymentMethod::Qris,
            'status' => $overrides['status'] ?? OrderStatus::Paid,
            'tracking_number' => $overrides['tracking_number'] ?? null,
        ]);

        $order->items()->create([
            'product_variant_id' => $variant->id,
            'product_name_snapshot' => $overrides['product_name'] ?? 'Kaos Polos',
            'variant_name_snapshot' => 'Size L',
            'unit_price' => 100000,
            'qty' => 2,
            'line_total' => 200000,
        ]);

        $order->payment()->create([
            'gateway' => 'mock',
            'payment_type' => 'qris',
            'amount' => 210000,
            'status' => PaymentStatus::Paid,
            'paid_at' => now(),
        ]);

        return $order;
    }
}
