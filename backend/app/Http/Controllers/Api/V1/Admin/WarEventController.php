<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\WarEventStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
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

    public function index(): JsonResponse
    {
        $events = WarEvent::query()
            ->with(['items.productVariant.product'])
            ->latest('id')
            ->paginate(15);

        return $this->success($events);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string'],
            'banner_url' => ['nullable', 'url', 'max:500'],
            'start_at' => ['required', 'date'],
            'end_at' => ['required', 'date', 'after:start_at'],
            'allow_cod' => ['sometimes', 'boolean'],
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
            'banner_url' => ['nullable', 'url', 'max:500'],
            'start_at' => ['sometimes', 'date'],
            'end_at' => ['sometimes', 'date'],
            'allow_cod' => ['sometimes', 'boolean'],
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

        $updated = DB::transaction(function () use ($event, $validated, $oldSnapshot, $request): WarEvent {
            $event->update(collect($validated)->only([
                'title', 'description', 'banner_url', 'start_at', 'end_at', 'allow_cod', 'payment_timeout_minutes', 'status',
            ])->toArray());

            if (isset($validated['items'])) {
                foreach ($validated['items'] as $itemData) {
                    // remaining_stock can never exceed the allocation;
                    // without this an update could inflate sellable stock
                    // beyond what was allocated (and beyond Redis sync).
                    if (isset($itemData['remaining_stock']) && $itemData['remaining_stock'] > $itemData['allocated_stock']) {
                        throw new ApiException('Stok tersisa tidak boleh melebihi stok alokasi.', 'STOCK_EXCEEDS_ALLOCATION', 422);
                    }

                    if (! empty($itemData['id'])) {
                        $item = WarEventItem::query()->where('war_event_id', $event->id)->findOrFail($itemData['id']);
                        $item->update([
                            'war_price' => $itemData['war_price'],
                            'allocated_stock' => $itemData['allocated_stock'],
                            'remaining_stock' => $itemData['remaining_stock'] ?? $item->remaining_stock,
                            'max_qty_per_user' => $itemData['max_qty_per_user'],
                        ]);
                    } else {
                        $event->items()->create([
                            'product_variant_id' => $itemData['product_variant_id'],
                            'war_price' => $itemData['war_price'],
                            'allocated_stock' => $itemData['allocated_stock'],
                            'remaining_stock' => $itemData['remaining_stock'] ?? $itemData['allocated_stock'],
                            'max_qty_per_user' => $itemData['max_qty_per_user'],
                        ]);
                    }
                }
            }

            $fresh = $event->fresh(['items.productVariant.product']);
            $this->audit->record($request->user(), 'war_event.updated', WarEvent::class, $event->id, $oldSnapshot, $fresh->toArray());

            return $fresh;
        });

        $this->warStock->syncEventToRedis($updated);

        return $this->success($updated, 'War Event diperbarui & Redis disinkronkan.');
    }

    public function syncRedis(Request $request, int $id): JsonResponse
    {
        $event = WarEvent::query()->with('items')->findOrFail($id);
        $this->warStock->syncEventToRedis($event);
        $this->audit->record($request->user(), 'war_event.redis_synced', WarEvent::class, $event->id);

        return $this->success($event, 'Counter stok Redis berhasil disinkronkan dengan database.');
    }
}
