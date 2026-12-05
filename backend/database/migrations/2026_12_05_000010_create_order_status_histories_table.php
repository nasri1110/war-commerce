<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_status_histories', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->string('status', 30);
            $table->text('note')->nullable();
            $table->timestamp('created_at')->nullable();

            $table->index(['order_id', 'created_at']);
            $table->index(['order_id', 'id']);
        });

        $this->backfill();
    }

    public function down(): void
    {
        Schema::dropIfExists('order_status_histories');
    }

    /**
     * Isi riwayat untuk order lama yang dibuat sebelum tabel ini ada,
     * diturunkan dari kolom timestamp yang sudah tersimpan di orders
     * (created_at sebagai status awal, lalu paid_at / shipped_at /
     * completed_at / cancelled_at bila terisi). Hanya order yang belum
     * punya baris riwayat sama sekali yang diisi, sehingga method ini
     * aman dipanggil ulang (idempoten).
     */
    public function backfill(): void
    {
        if (! Schema::hasTable('orders') || ! Schema::hasTable('order_status_histories')) {
            return;
        }

        // Mode checkout per war event menentukan status awal order war:
        // approval -> pending_approval, selain itu mengikuti metode bayar.
        $checkoutModes = [];
        if (Schema::hasTable('war_events') && Schema::hasColumn('war_events', 'checkout_mode')) {
            $checkoutModes = DB::table('war_events')->pluck('checkout_mode', 'id')->all();
        }

        DB::table('orders')
            ->whereNotExists(function ($query): void {
                $query->select(DB::raw(1))
                    ->from('order_status_histories')
                    ->whereColumn('order_status_histories.order_id', 'orders.id');
            })
            ->orderBy('id')
            ->chunkById(200, function ($orders) use ($checkoutModes): void {
                $rows = [];

                foreach ($orders as $order) {
                    foreach ($this->entriesFor($order, $checkoutModes) as $entry) {
                        $rows[] = [
                            'order_id' => $order->id,
                            'status' => $entry['status'],
                            'note' => 'Backfill dari data pesanan lama.',
                            'created_at' => $entry['at'],
                        ];
                    }
                }

                if ($rows !== []) {
                    DB::table('order_status_histories')->insert($rows);
                }
            });
    }

    /**
     * @param  array<int, string>  $checkoutModes
     * @return list<array{status: string, at: string}>
     */
    private function entriesFor(object $order, array $checkoutModes): array
    {
        // Status awal mengikuti logika CheckoutService: mode persetujuan
        // admin selalu mulai dari pending_approval, COD langsung
        // processing, sisanya menunggu pembayaran.
        $initial = 'pending_payment';
        if ($order->war_event_id !== null && ($checkoutModes[$order->war_event_id] ?? null) === 'approval') {
            $initial = 'pending_approval';
        } elseif ($order->payment_method === 'cod') {
            $initial = 'processing';
        }

        $entries = [['status' => $initial, 'at' => $order->created_at]];

        if (! empty($order->paid_at)) {
            $entries[] = ['status' => 'paid', 'at' => $order->paid_at];
        }
        if (! empty($order->shipped_at)) {
            $entries[] = ['status' => 'shipped', 'at' => $order->shipped_at];
        }
        if (! empty($order->completed_at)) {
            $entries[] = ['status' => 'completed', 'at' => $order->completed_at];
        }
        if (! empty($order->cancelled_at)) {
            $entries[] = ['status' => 'cancelled', 'at' => $order->cancelled_at];
        }

        // Status akhir yang tidak punya kolom timestamp sendiri
        // (expired/rejected, atau cancelled tanpa cancelled_at) ditutup
        // dengan updated_at agar timeline tidak menggantung.
        $current = (string) $order->status;
        $recorded = array_column($entries, 'status');
        if (in_array($current, ['expired', 'rejected', 'cancelled'], true) && ! in_array($current, $recorded, true)) {
            $entries[] = ['status' => $current, 'at' => $order->updated_at];
        } elseif ($current === 'paid' && ! in_array('paid', $recorded, true)) {
            $entries[] = ['status' => 'paid', 'at' => $order->updated_at];
        } elseif ($current === 'processing' && ! in_array('processing', $recorded, true)) {
            $entries[] = ['status' => 'processing', 'at' => $order->updated_at];
        } elseif ($current === 'shipped' && ! in_array('shipped', $recorded, true)) {
            $entries[] = ['status' => 'shipped', 'at' => $order->updated_at];
        } elseif ($current === 'completed' && ! in_array('completed', $recorded, true)) {
            $entries[] = ['status' => 'completed', 'at' => $order->updated_at];
        }

        // Urutkan kronologis dan buang entri status yang sama berturut-turut.
        usort($entries, fn (array $a, array $b): int => strcmp((string) $a['at'], (string) $b['at']));

        $deduped = [];
        foreach ($entries as $entry) {
            if ($entry['at'] === null || $entry['at'] === '') {
                continue;
            }
            if ($deduped !== [] && end($deduped)['status'] === $entry['status']) {
                continue;
            }
            $deduped[] = $entry;
        }

        return $deduped;
    }
};
