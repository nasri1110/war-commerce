<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Models\WarEvent;
use App\Notifications\AdminNewApprovalQueue;
use App\Notifications\BuyerOrderApproved;
use App\Notifications\BuyerOrderExpired;
use App\Notifications\BuyerOrderPaid;
use App\Notifications\BuyerOrderRejected;
use App\Notifications\BuyerOrderShipped;
use App\Services\OrderExpirationService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

class NotificationTest extends TestCase
{
    use RefreshDatabase;

    public function test_approval_checkout_notifies_admin_and_owner_only(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $owner = User::factory()->create(['role' => UserRole::Owner]);
        $otherUser = User::factory()->create();

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');
        $orderNumber = Order::query()->findOrFail($orderId)->order_number;

        Notification::assertSentTo($admin, AdminNewApprovalQueue::class, function ($notification, $channels) use ($orderNumber) {
            $data = $notification->toDatabase($notification);

            return $channels === ['database']
                && $data['event'] === 'admin_new_approval_queue'
                && $data['order_number'] === $orderNumber
                && $data['url'] === '/admin';
        });
        Notification::assertSentTo($owner, AdminNewApprovalQueue::class);
        Notification::assertNotSentTo($buyer, AdminNewApprovalQueue::class);
        Notification::assertNotSentTo($otherUser, AdminNewApprovalQueue::class);
    }

    public function test_approve_sends_in_app_and_queued_email_notification_to_buyer(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        Notification::assertSentTo($buyer, BuyerOrderApproved::class, function ($notification, $channels) use ($buyer) {
            $data = $notification->toDatabase($buyer);
            $mail = $notification->toMail($buyer);

            return $notification instanceof ShouldQueue
                && in_array('database', $channels, true)
                && in_array('mail', $channels, true)
                && $data['event'] === 'order_approved'
                && $data['title'] === 'Kamu terpilih! Segera bayar'
                && $data['expires_at'] !== null
                && $data['payment_timeout_minutes'] === 10
                && $data['url'] === '/orders/'.$data['order_number']
                && str_contains($data['message'], 'Selesaikan pembayaran sebelum')
                && $mail->subject === 'Kamu terpilih! Segera bayar — WarDrop';
        });
    }

    public function test_approve_creates_database_notification_row_for_buyer(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        $this->assertDatabaseHas('notifications', [
            'type' => BuyerOrderApproved::class,
            'notifiable_type' => User::class,
            'notifiable_id' => $buyer->id,
            'read_at' => null,
        ]);

        $row = $buyer->notifications()->firstOrFail();
        $this->assertSame('order_approved', $row->data['event']);
        $this->assertSame($orderId, $row->data['order_id']);
        $this->assertNotNull($row->data['expires_at']);
    }

    public function test_reject_notification_contains_reason_and_uses_email_channel(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/reject", [
            'reason' => 'Akun terindikasi bot',
        ])->assertStatus(200);

        Notification::assertSentTo($buyer, BuyerOrderRejected::class, function ($notification, $channels) use ($buyer) {
            $data = $notification->toDatabase($buyer);

            return $notification instanceof ShouldQueue
                && in_array('database', $channels, true)
                && in_array('mail', $channels, true)
                && $data['event'] === 'order_rejected'
                && $data['rejection_reason'] === 'Akun terindikasi bot'
                && str_contains($data['message'], 'Akun terindikasi bot');
        });
    }

    public function test_paid_notification_sent_once_even_when_settlement_replayed(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderNumber = $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.order_number');
        $orderId = (int) Order::query()->where('order_number', $orderNumber)->value('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")->assertStatus(200);

        // Webhook/simulasi kedua tidak boleh mengirim notifikasi lagi.
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")->assertStatus(200);

        Notification::assertSentTo($buyer, BuyerOrderPaid::class, function ($notification, $channels) use ($buyer) {
            $data = $notification->toDatabase($buyer);

            return $channels === ['database']
                && $data['event'] === 'order_paid'
                && $data['title'] === 'Pembayaran diterima';
        });
        Notification::assertSentToTimes($buyer, BuyerOrderPaid::class, 1);
    }

    public function test_expired_and_cancelled_orders_notify_buyer_once(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        // Pemenang tidak membayar sampai batas QRIS 10 menit lewat.
        $this->travel(11)->minutes();
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        // Panggilan ulang tidak mengubah status -> tidak ada notifikasi kedua.
        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Expired);
        $this->travelBack();

        Notification::assertSentTo($buyer, BuyerOrderExpired::class, function ($notification, $channels) use ($buyer) {
            $data = $notification->toDatabase($buyer);

            return $channels === ['database']
                && $data['event'] === 'order_expired'
                && $data['status'] === OrderStatus::Expired->value;
        });
        Notification::assertSentToTimes($buyer, BuyerOrderExpired::class, 1);
    }

    public function test_cancelled_order_notifies_buyer_with_cancelled_event(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        app(OrderExpirationService::class)->releaseOrder($orderId, OrderStatus::Cancelled);

        Notification::assertSentTo($buyer, BuyerOrderExpired::class, function ($notification) use ($buyer) {
            $data = $notification->toDatabase($buyer);

            return $data['event'] === 'order_cancelled'
                && $data['title'] === 'Pesanan dibatalkan'
                && $data['status'] === OrderStatus::Cancelled->value;
        });
    }

    public function test_shipped_order_notifies_buyer_with_tracking_number(): void
    {
        Notification::fake();

        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderNumber = $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.order_number');
        $orderId = (int) Order::query()->where('order_number', $orderNumber)->value('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")->assertStatus(200);
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/ship", [
            'tracking_number' => 'JNE123456789',
        ])->assertStatus(200);

        Notification::assertSentTo($buyer, BuyerOrderShipped::class, function ($notification, $channels) use ($buyer) {
            $data = $notification->toDatabase($buyer);

            return $channels === ['database']
                && $data['event'] === 'order_shipped'
                && $data['tracking_number'] === 'JNE123456789'
                && str_contains($data['message'], 'JNE123456789');
        });
    }

    public function test_notifications_api_lists_own_newest_first_with_pagination(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderNumber = $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.order_number');
        $orderId = (int) Order::query()->where('order_number', $orderNumber)->value('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);
        $this->travel(2)->seconds();
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")->assertStatus(200);
        $this->travelBack();

        $res = $this->actingAs($buyer)->getJson('/api/v1/notifications');
        $res->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('meta.pagination.total', 2)
            ->assertJsonPath('data.data.0.type', BuyerOrderPaid::class)
            ->assertJsonPath('data.data.0.data.event', 'order_paid')
            ->assertJsonPath('data.data.0.read_at', null)
            ->assertJsonPath('data.data.1.type', BuyerOrderApproved::class)
            ->assertJsonPath('data.data.1.data.order_number', $orderNumber);

        // per_page tervalidasi pola yang ada (min 5) dan membatasi hasil.
        $this->actingAs($buyer)->getJson('/api/v1/notifications?per_page=5')
            ->assertStatus(200)
            ->assertJsonCount(2, 'data.data');
        $this->actingAs($buyer)->getJson('/api/v1/notifications?per_page=2')
            ->assertStatus(422);
    }

    public function test_unread_count_mark_read_and_read_all(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);

        $orderNumber = $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.order_number');
        $orderId = (int) Order::query()->where('order_number', $orderNumber)->value('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);
        $this->actingAs($buyer)->postJson("/api/v1/orders/{$orderNumber}/simulate-pay")->assertStatus(200);

        $this->actingAs($buyer)->getJson('/api/v1/notifications/unread-count')
            ->assertStatus(200)
            ->assertJsonPath('data.count', 2);

        $notificationId = $buyer->notifications()->firstOrFail()->id;

        $this->actingAs($buyer)->postJson("/api/v1/notifications/{$notificationId}/read")
            ->assertStatus(200)
            ->assertJsonPath('data.id', $notificationId)
            ->assertJsonPath('data.read_at', fn ($value) => $value !== null);

        $this->actingAs($buyer)->getJson('/api/v1/notifications/unread-count')
            ->assertStatus(200)
            ->assertJsonPath('data.count', 1);

        $this->actingAs($buyer)->postJson('/api/v1/notifications/read-all')
            ->assertStatus(200)
            ->assertJsonPath('data.updated', 1);

        $this->actingAs($buyer)->getJson('/api/v1/notifications/unread-count')
            ->assertStatus(200)
            ->assertJsonPath('data.count', 0);
    }

    public function test_user_cannot_access_or_mark_other_users_notifications(): void
    {
        [$buyer, $address, $variant, $warItem] = $this->makeApprovalScenario();
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $stranger = User::factory()->create();

        $orderId = (int) $this->checkoutApproval($buyer, $address, $variant, $warItem)->json('data.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/orders/{$orderId}/approve")->assertStatus(200);

        $notificationId = $buyer->notifications()->firstOrFail()->id;

        // User lain: daftar kosong, unread 0, mark-read 404 (IDOR-safe).
        $this->actingAs($stranger)->getJson('/api/v1/notifications')
            ->assertStatus(200)
            ->assertJsonPath('meta.pagination.total', 0);
        $this->actingAs($stranger)->getJson('/api/v1/notifications/unread-count')
            ->assertStatus(200)
            ->assertJsonPath('data.count', 0);
        $this->actingAs($stranger)->postJson("/api/v1/notifications/{$notificationId}/read")
            ->assertStatus(404);

        // Notifikasi pembeli tetap belum terbaca.
        $this->assertNull($buyer->notifications()->firstOrFail()->read_at);
    }

    public function test_guest_cannot_access_notification_endpoints(): void
    {
        $this->getJson('/api/v1/notifications')->assertStatus(401);
        $this->getJson('/api/v1/notifications/unread-count')->assertStatus(401);
        $this->postJson('/api/v1/notifications/read-all')->assertStatus(401);
        $this->postJson('/api/v1/notifications/00000000-0000-0000-0000-000000000000/read')->assertStatus(401);
    }

    /**
     * Skenario dasar: event approval aktif, 1 produk, stok war 1.
     *
     * @return array{0: User, 1: mixed, 2: mixed, 3: mixed, 4: WarEvent}
     */
    private function makeApprovalScenario(): array
    {
        $buyer = User::factory()->create();
        $address = $this->createAddress($buyer);

        $product = Product::create([
            'name' => 'Approval Limited',
            'slug' => 'approval-limited-'.uniqid(),
            'is_active' => true,
        ]);
        $variant = $product->variants()->create([
            'sku' => 'AL-'.uniqid(),
            'name' => 'Size 42',
            'price' => 500000,
            'weight_gram' => 800,
            'stock_regular' => 10,
            'is_active' => true,
        ]);

        $warEvent = WarEvent::create([
            'title' => 'Approval Flash Drop',
            'slug' => 'approval-flash-'.uniqid(),
            'start_at' => now()->subMinutes(5),
            'end_at' => now()->addHour(),
            'allow_cod' => false,
            'checkout_mode' => WarCheckoutMode::Approval,
            'payment_timeout_minutes' => 15,
            'status' => WarEventStatus::Active,
        ]);

        $warItem = $warEvent->items()->create([
            'product_variant_id' => $variant->id,
            'war_price' => 250000,
            'allocated_stock' => 1,
            'remaining_stock' => 1,
            'max_qty_per_user' => 1,
        ]);

        return [$buyer, $address, $variant, $warItem, $warEvent];
    }

    private function checkoutApproval(User $buyer, $address, $variant, $warItem)
    {
        $this->actingAs($buyer)->postJson('/api/v1/cart/items', [
            'product_variant_id' => $variant->id,
            'war_event_item_id' => $warItem->id,
            'qty' => 1,
        ])->assertStatus(201);

        return $this->actingAs($buyer)->postJson('/api/v1/checkout', [
            'address_id' => $address->id,
            'payment_method' => 'qris',
            'courier_code' => 'jne',
            'courier_service' => 'REG',
        ]);
    }

    private function createAddress(User $user)
    {
        return $user->addresses()->create([
            'label' => 'Rumah',
            'recipient_name' => $user->name,
            'phone' => $user->phone,
            'province' => 'DKI Jakarta',
            'city' => 'Jakarta Selatan',
            'district' => 'Setiabudi',
            'postal_code' => '12910',
            'full_address' => 'Jl. Sudirman No. 1',
            'is_default' => true,
        ]);
    }
}
