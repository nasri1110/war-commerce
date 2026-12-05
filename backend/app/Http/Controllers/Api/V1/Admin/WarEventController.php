<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\WarCheckoutMode;
use App\Enums\WarEventStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\WarEvent;
use App\Models\WarEventItem;
use App\Services\AuditLogService;
use App\Services\WarStockService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class WarEventController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly WarStockService $warStock,
        private readonly AuditLogService $audit,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $events = WarEvent::query()
            ->with(['items.productVariant.product'])
            ->latest('id')
            ->paginate($validated['per_page'] ?? 15);

        return $this->paginated($events);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'banner_url' => ['nullable', 'url:http,https', 'max:500'],
            'start_at' => ['required', 'date'],
            'end_at' => ['required', 'date', 'after:start_at'],
            'allow_cod' => ['sometimes', 'boolean'],
            'checkout_mode' => ['sometimes', Rule::enum(WarCheckoutMode::class)],
            'payment_timeout_minutes' => ['sometimes', 'integer', 'min:3', 'max:120'],
            'status' => ['required', Rule::enum(WarEventStatus::class)],
            'items' => ['required', 'array', 'min:1'],
            'items.*.product_variant_id' => ['required', 'exists:product_variants,id'],
            'items.*.war_price' => ['required', 'integer', 'min:1000'],
            'items.*.allocated_stock' => ['required', 'integer', 'min:1'],
            'items.*.max_qty_per_user' => ['required', 'integer', 'min:1', 'max:10'],
        ]);

        $event = DB::transaction(function () use ($validated, $request): WarEvent {
            $event = WarEvent::create([
                'title' => $validated['title'],
                'slug' => Str::slug($validated['title']).'-'.strtolower(Str::random(4)),
                'description' => $validated['description'] ?? null,
                'banner_url' => $validated['banner_url'] ?? null,
                'start_at' => $validated['start_at'],
                'end_at' => $validated['end_at'],
                'allow_cod' => $validated['allow_cod'] ?? false,
                'checkout_mode' => isset($validated['checkout_mode'])
                    ? WarCheckoutMode::from($validated['checkout_mode'])
                    : WarCheckoutMode::Direct,
                'payment_timeout_minutes' => $validated['payment_timeout_minutes'] ?? 15,
                'status' => WarEventStatus::from($validated['status']),
            ]);

            foreach ($validated['items'] as $itemData) {
                $event->items()->create([
                    'product_variant_id' => $itemData['product_variant_id'],
                    'war_price' => $itemData['war_price'],
                    'allocated_stock' => $itemData['allocated_stock'],
                    'remaining_stock' => $itemData['allocated_stock'],
                    'max_qty_per_user' => $itemData['max_qty_per_user'],
                ]);
            }

            $this->audit->record($request->user(), 'war_event.created', WarEvent::class, $event->id, null, $event->load('items')->toArray());

            return $event->load(['items.productVariant.product']);
        });

        $this->warStock->syncEventToRedis($event);

        return $this->created($event, 'War Event berhasil dibuat & stok Redis disinkronkan.');
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $event = WarEvent::query()->with('items')->findOrFail($id);

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'banner_url' => ['nullable', 'url:http,https', 'max:500'],
            'start_at' => ['sometimes', 'date'],
            'end_at' => ['sometimes', 'date'],
            'allow_cod' => ['sometimes', 'boolean'],
            'checkout_mode' => ['sometimes', Rule::enum(WarCheckoutMode::class)],
            'payment_timeout_minutes' => ['sometimes', 'integer', 'min:3', 'max:120'],
            'status' => ['sometimes', Rule::enum(WarEventStatus::class)],
            'items' => ['sometimes', 'array', 'min:1'],
            'items.*.id' => ['nullable', 'integer'],
            'items.*.product_variant_id' => ['required_with:items', 'exists:product_variants,id'],
            'items.*.war_price' => ['required_with:items', 'integer', 'min:1000'],
            'items.*.allocated_stock' => ['required_with:items', 'integer', 'min:1'],
            'items.*.remaining_stock' => ['sometimes', 'integer', 'min:0'],
            'items.*.max_qty_per_user' => ['required_with:items', 'integer', 'min:1', 'max:10'],
        ]);

        // store() validates end_at after start_at, but update() only checks
        // each field in isolation: an update could move end_at before
        // start_at and silently create an event that can never go live.
        $effectiveStart = isset($validated['start_at']) ? Carbon::parse($validated['start_at']) : $event->start_at;
        $effectiveEnd = isset($validated['end_at']) ? Carbon::parse($validated['end_at']) : $event->end_at;
        if ($effectiveEnd->lte($effectiveStart)) {
            throw new ApiException('Waktu berakhir harus setelah waktu mulai.', 'INVALID_EVENT_WINDOW', 422);
        }

        $oldSnapshot = $event->toArray();
        $removedItemIds = [];

        $updated = DB::transaction(function () use ($event, $validated, $oldSnapshot, $request, &$removedItemIds): WarEvent {
            // checkout_mode hanya memengaruhi checkout berikutnya; order yang
            // sudah terlanjur masuk antrean tetap bisa di-approve/ditolak.
            $event->update(collect($validated)->only([
                'title', 'description', 'banner_url', 'start_at', 'end_at', 'allow_cod', 'checkout_mode', 'payment_timeout_minutes', 'status',
            ])->toArray());

            if (isset($validated['items'])) {
                $keptItemIds = [];

                foreach ($validated['items'] as $itemData) {
                    // remaining_stock can never exceed the allocation;
                    // without this an update could inflate sellable stock
                    // beyond what was allocated (and beyond Redis sync).
                    if (isset($itemData['remaining_stock']) && $itemData['remaining_stock'] > $itemData['allocated_stock']) {
                        throw new ApiException('Stok tersisa tidak boleh melebihi stok alokasi.', 'STOCK_EXCEEDS_ALLOCATION', 422);
                    }

                    if (! empty($itemData['id'])) {
                        $item = WarEventItem::query()->where('war_event_id', $event->id)->findOrFail($itemData['id']);
                        $keptItemIds[] = $item->id;

                        // Changing which variant an item sells rewrites what
                        // past orders bought; only allowed before any order
                        // references the item.
                        if ((int) $itemData['product_variant_id'] !== (int) $item->product_variant_id
                            && OrderItem::query()->where('war_event_item_id', $item->id)->exists()) {
                            throw new ApiException('Varian item tidak bisa diganti karena sudah ada pesanan untuk item ini.', 'ITEM_HAS_ORDERS', 422);
                        }

                        // Keep sold quantity stable when the allocation
                        // changes: remaining moves by the same delta unless
                        // the admin set it explicitly. An allocation below
                        // what is already sold can never be satisfied.
                        if (isset($itemData['remaining_stock'])) {
                            $newRemaining = (int) $itemData['remaining_stock'];
                        } else {
                            $newRemaining = $item->remaining_stock + ((int) $itemData['allocated_stock'] - $item->allocated_stock);
                            if ($newRemaining < 0) {
                                throw new ApiException('Stok alokasi tidak boleh lebih kecil dari jumlah yang sudah terjual.', 'ALLOCATION_BELOW_SOLD', 422);
                            }
                        }

                        $item->update([
                            'product_variant_id' => $itemData['product_variant_id'],
                            'war_price' => $itemData['war_price'],
                            'allocated_stock' => $itemData['allocated_stock'],
                            'remaining_stock' => $newRemaining,
                            'max_qty_per_user' => $itemData['max_qty_per_user'],
                        ]);
                    } else {
                        $created = $event->items()->create([
                            'product_variant_id' => $itemData['product_variant_id'],
                            'war_price' => $itemData['war_price'],
                            'allocated_stock' => $itemData['allocated_stock'],
                            'remaining_stock' => $itemData['remaining_stock'] ?? $itemData['allocated_stock'],
                            'max_qty_per_user' => $itemData['max_qty_per_user'],
                        ]);
                        $keptItemIds[] = $created->id;
                    }
                }

                // Items left out of the payload are removed, unless an
                // order already references them (history must stay intact).
                $staleItems = $event->items()->whereNotIn('id', $keptItemIds)->get();
                foreach ($staleItems as $staleItem) {
                    if (OrderItem::query()->where('war_event_item_id', $staleItem->id)->exists()) {
                        throw new ApiException('Item tidak bisa dihapus karena sudah ada pesanan untuk item ini.', 'ITEM_HAS_ORDERS', 422);
                    }
                    $removedItemIds[] = $staleItem->id;
                    $staleItem->delete();
                }
            }

            $fresh = $event->fresh(['items.productVariant.product']);
            $this->audit->record($request->user(), 'war_event.updated', WarEvent::class, $event->id, $oldSnapshot, $fresh->toArray());

            return $fresh;
        });

        foreach ($removedItemIds as $removedItemId) {
            $this->warStock->removeItemFromRedis($removedItemId);
        }
        $this->warStock->syncEventToRedis($updated);

        return $this->success($updated, 'War Event diperbarui & Redis disinkronkan.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $event = WarEvent::query()->with('items')->findOrFail($id);

        // Orders keep a nullOnDelete link to the event, but deleting an
        // event with sales would orphan its order history. Block instead.
        $hasOrders = Order::query()->where('war_event_id', $event->id)->exists()
            || OrderItem::query()->whereIn('war_event_item_id', $event->items->pluck('id'))->exists();
        if ($hasOrders) {
            throw new ApiException('Event rilis tidak bisa dihapus karena sudah memiliki pesanan. Akhiri event sebagai gantinya.', 'EVENT_HAS_ORDERS', 422);
        }

        $snapshot = $event->toArray();

        DB::transaction(function () use ($event, $request, $snapshot): void {
            $this->audit->record($request->user(), 'war_event.deleted', WarEvent::class, $event->id, $snapshot, null);
            $event->delete();
        });

        $this->warStock->removeEventFromRedis($event);

        return $this->success(null, 'War Event berhasil dihapus.');
    }

    public function syncRedis(Request $request, int $id): JsonResponse
    {
        $event = WarEvent::query()->with('items')->findOrFail($id);
        $this->warStock->syncEventToRedis($event);
        $this->audit->record($request->user(), 'war_event.redis_synced', WarEvent::class, $event->id);

        return $this->success($event, 'Counter stok Redis berhasil disinkronkan dengan database.');
    }
}
