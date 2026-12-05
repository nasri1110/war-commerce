<?php

namespace App\Console\Commands;

use App\Enums\WarEventStatus;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\WarEventItem;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Delete products that lost their category (category_id = null,
 * e.g. after their category was deleted — the FK is nullOnDelete).
 *
 * Safety rules, in order:
 *  - A product referenced by order_items is NEVER deleted: order
 *    history must survive (the FK is restrictOnDelete as a second
 *    line of defence). Such products are reported and skipped.
 *  - A product whose variants sit in an ACTIVE war event is skipped
 *    and reported: removing it mid-war would break live checkouts.
 *  - Otherwise the product is deleted; its war_event_items are
 *    removed explicitly first (they would cascade anyway), and
 *    variants/images/cart items cascade via FK.
 *
 * Use --dry-run to preview without deleting anything.
 */
class CleanupOrphanProductsCommand extends Command
{
    protected $signature = 'products:cleanup-orphans {--dry-run : Tampilkan produk yang akan dihapus tanpa benar-benar menghapus}';

    protected $description = 'Hapus produk tanpa kategori (yatim) yang tidak punya riwayat pesanan dan tidak sedang dipakai war aktif';

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');

        $orphans = Product::query()
            ->whereNull('category_id')
            ->with('variants')
            ->orderBy('id')
            ->get();

        if ($orphans->isEmpty()) {
            $this->info('Tidak ada produk tanpa kategori. Bersih.');

            return self::SUCCESS;
        }

        $this->info("Ditemukan {$orphans->count()} produk tanpa kategori.".($dryRun ? ' (dry-run: tidak ada yang dihapus)' : ''));

        $deleted = 0;
        $skippedOrders = 0;
        $skippedActiveWar = 0;

        foreach ($orphans as $product) {
            $variantIds = $product->variants->pluck('id')->all();
            $label = "#{$product->id} \"{$product->name}\" ({$product->slug})";

            $orderItemCount = $variantIds === []
                ? 0
                : OrderItem::query()->whereIn('product_variant_id', $variantIds)->count();

            if ($orderItemCount > 0) {
                $skippedOrders++;
                $this->warn("DILEWATI {$label} — masih direferensikan {$orderItemCount} order item (riwayat pesanan tidak boleh hilang).");

                continue;
            }

            $warItems = $variantIds === []
                ? collect()
                : WarEventItem::query()->whereIn('product_variant_id', $variantIds)->with('warEvent')->get();

            $activeWar = $warItems->first(
                fn (WarEventItem $item): bool => $item->warEvent !== null && $item->warEvent->status === WarEventStatus::Active
            );

            if ($activeWar !== null) {
                $skippedActiveWar++;
                $this->warn("DILEWATI {$label} — masih dipakai war event aktif \"{$activeWar->warEvent->title}\".");

                continue;
            }

            if ($dryRun) {
                $this->line("AKAN DIHAPUS {$label} — {$warItems->count()} item war ikut terhapus.");
                $deleted++;

                continue;
            }

            DB::transaction(function () use ($product, $warItems): void {
                // Explicit war-item removal first so the summary below
                // is honest even if FK cascades change later; variants,
                // images and cart items cascade from the product row.
                WarEventItem::query()->whereIn('id', $warItems->pluck('id')->all())->delete();
                $product->delete();
            });

            $deleted++;
            $this->line("DIHAPUS {$label} — {$warItems->count()} item war ikut terhapus.");
        }

        $verb = $dryRun ? 'akan dihapus' : 'dihapus';
        $this->info("Ringkasan: {$deleted} produk {$verb}, {$skippedOrders} dilewati (riwayat pesanan), {$skippedActiveWar} dilewati (war aktif).");

        return self::SUCCESS;
    }
}
