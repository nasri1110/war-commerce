<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Hot lookup paths that had no index (PostgreSQL does not index
     * foreign keys automatically):
     *
     * - order_items.order_id        — every order serialization loads items
     * - order_items.war_event_item_id — CheckoutService/CartService sum
     *   already-purchased qty per war item on every war checkout/cart add
     * - payments.order_id           — every order serialization loads payment
     */
    public function up(): void
    {
        Schema::table('order_items', function (Blueprint $table): void {
            $table->index('order_id', 'order_items_order_id_index');
            $table->index('war_event_item_id', 'order_items_war_event_item_id_index');
        });

        Schema::table('payments', function (Blueprint $table): void {
            $table->index('order_id', 'payments_order_id_index');
        });
    }

    public function down(): void
    {
        Schema::table('order_items', function (Blueprint $table): void {
            $table->dropIndex('order_items_order_id_index');
            $table->dropIndex('order_items_war_event_item_id_index');
        });

        Schema::table('payments', function (Blueprint $table): void {
            $table->dropIndex('payments_order_id_index');
        });
    }
};
