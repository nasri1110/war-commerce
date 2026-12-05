<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Exceptions\ApiException;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\OrderItem;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\WarEventItem;

class CartService
{
    public function getOrCreateCart(User $user): Cart
    {
        return Cart::query()->firstOrCreate(['user_id' => $user->id]);
    }

    public function summary(User $user): array
    {
        $cart = $this->getOrCreateCart($user);
        $cart->load([
            'items.productVariant.product',
            'items.warEventItem.warEvent',
        ]);

        $subtotal = 0;
        $totalWeightGram = 0;
        $hasWarItems = false;
        $warAllowsCod = true;

        $items = $cart->items->map(function (CartItem $item) use (&$subtotal, &$totalWeightGram, &$hasWarItems, &$warAllowsCod): array {
            $variant = $item->productVariant;
            $warItem = $item->warEventItem;

            $unitPrice = $warItem ? $warItem->war_price : $variant->price;
            $lineTotal = $unitPrice * $item->qty;
            $subtotal += $lineTotal;
            $totalWeightGram += $variant->weight_gram * $item->qty;

            if ($warItem) {
                $hasWarItems = true;
                if (! $warItem->warEvent->allow_cod) {
                    $warAllowsCod = false;
                }
            }

            return [
                'id' => $item->id,
                'qty' => $item->qty,
                'unit_price' => $unitPrice,
                'line_total' => $lineTotal,
                'is_war_item' => $warItem !== null,
                'max_qty_per_user' => $warItem?->max_qty_per_user,
                'available_stock' => $warItem ? $warItem->remaining_stock : $variant->stock_regular,
                'product' => [
                    'id' => $variant->product->id,
                    'name' => $variant->product->name,
                    'slug' => $variant->product->slug,
                    'thumbnail_url' => $variant->product->thumbnail_url,
                ],
                'variant' => [
                    'id' => $variant->id,
                    'sku' => $variant->sku,
                    'name' => $variant->name,
                    'weight_gram' => $variant->weight_gram,
                ],
                'war_event' => $warItem ? [
                    'id' => $warItem->warEvent->id,
                    'title' => $warItem->warEvent->title,
                    'slug' => $warItem->warEvent->slug,
                    'war_event_item_id' => $warItem->id,
                    'is_live' => $warItem->warEvent->isLiveNow(),
                    'allow_cod' => $warItem->warEvent->allow_cod,
                    'checkout_mode' => $warItem->warEvent->checkout_mode->value,
                ] : null,
            ];
        })->values();

        return [
            'id' => $cart->id,
            'items' => $items,
            'item_count' => $items->sum('qty'),
            'subtotal' => $subtotal,
            'total_weight_gram' => $totalWeightGram,
            'has_war_items' => $hasWarItems,
            'war_allows_cod' => $warAllowsCod,
        ];
    }

    public function addItem(User $user, int $variantId, int $qty, ?int $warEventItemId = null): array
    {
        $cart = $this->getOrCreateCart($user);
        $variant = ProductVariant::query()->with('product')->findOrFail($variantId);

        if (! $variant->is_active || ! $variant->product->is_active) {
            throw new ApiException('Produk atau varian sedang tidak tersedia.', 'PRODUCT_INACTIVE', 422);
        }

        $existing = CartItem::query()
            ->where('cart_id', $cart->id)
            ->where('product_variant_id', $variantId)
            ->where('war_event_item_id', $warEventItemId)
            ->first();

        $newQty = ($existing?->qty ?? 0) + $qty;
        $this->validateItemQuotaAndStock($user, $variant, $warEventItemId, $newQty);

        if ($existing) {
            $existing->update(['qty' => $newQty]);
        } else {
            CartItem::create([
                'cart_id' => $cart->id,
                'product_variant_id' => $variantId,
                'war_event_item_id' => $warEventItemId,
                'qty' => $qty,
            ]);
        }

        return $this->summary($user);
    }

    public function updateItemQty(User $user, int $cartItemId, int $qty): array
    {
        $cart = $this->getOrCreateCart($user);
        $item = CartItem::query()
            ->where('cart_id', $cart->id)
            ->with('productVariant')
            ->findOrFail($cartItemId);

        $this->validateItemQuotaAndStock($user, $item->productVariant, $item->war_event_item_id, $qty);
        $item->update(['qty' => $qty]);

        return $this->summary($user);
    }

    public function removeItem(User $user, int $cartItemId): array
    {
        $cart = $this->getOrCreateCart($user);
        CartItem::query()->where('cart_id', $cart->id)->whereKey($cartItemId)->delete();

        return $this->summary($user);
    }

    public function clear(User $user): void
    {
        $cart = $this->getOrCreateCart($user);
        $cart->items()->delete();
    }

    private function validateItemQuotaAndStock(User $user, ProductVariant $variant, ?int $warEventItemId, int $targetQty): void
    {
        if ($warEventItemId !== null) {
            $warItem = WarEventItem::query()->with('warEvent')->findOrFail($warEventItemId);
            if ($warItem->product_variant_id !== $variant->id) {
                throw new ApiException('Varian produk tidak sesuai dengan item war.', 'WAR_VARIANT_MISMATCH', 422);
            }

            if (! $warItem->warEvent->isLiveNow()) {
                throw new ApiException('Sesi War belum dimulai atau sudah berakhir.', 'WAR_NOT_ACTIVE', 422);
            }

            if ($warItem->remaining_stock < $targetQty) {
                throw new ApiException('Stok War tidak mencukupi.', 'OUT_OF_STOCK', 409);
            }

            $alreadyPurchased = (int) OrderItem::query()
                ->where('war_event_item_id', $warItem->id)
                ->whereHas('order', function ($q) use ($user): void {
                    $q->where('user_id', $user->id)
                        ->whereNotIn('status', [OrderStatus::Cancelled->value, OrderStatus::Expired->value, OrderStatus::Rejected->value]);
                })
                ->sum('qty');

            if (($alreadyPurchased + $targetQty) > $warItem->max_qty_per_user) {
                throw new ApiException(
                    "Batas pembelian war maksimal {$warItem->max_qty_per_user} pcs per akun.",
                    'MAX_QTY_EXCEEDED',
                    422,
                );
            }

            return;
        }

        if ($variant->stock_regular < $targetQty) {
            throw new ApiException('Stok produk reguler tidak mencukupi.', 'OUT_OF_STOCK', 409);
        }
    }
}
