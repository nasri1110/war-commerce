<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\ReviewStatus;
use App\Http\Controllers\Controller;
use App\Models\Review;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class ReviewController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
            'status' => ['sometimes', 'nullable', Rule::enum(ReviewStatus::class)],
            'product_id' => ['sometimes', 'nullable', 'integer'],
        ]);

        $query = Review::query()
            ->with(['user:id,name,email', 'product:id,name,slug'])
            ->latest('id');

        if (! empty($validated['status'])) {
            $query->where('status', $validated['status']);
        }
        if (! empty($validated['product_id'])) {
            $query->where('product_id', $validated['product_id']);
        }

        $paginator = $query->paginate($validated['per_page'] ?? 15);
        $paginator->through(fn (Review $review): array => $this->present($review));

        return $this->paginated($paginator);
    }

    public function moderate(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', Rule::enum(ReviewStatus::class)],
        ]);

        $review = Review::query()->findOrFail($id);
        $oldStatus = $review->status->value;
        $newStatus = ReviewStatus::from($validated['status']);

        $review->update(['status' => $newStatus]);
        $review->load(['user:id,name,email', 'product:id,name,slug']);

        $this->audit->record(
            $request->user(),
            'review.moderated',
            Review::class,
            $review->id,
            ['status' => $oldStatus],
            ['status' => $newStatus->value],
        );

        return $this->success($this->present($review), 'Status ulasan diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $review = Review::query()->findOrFail($id);
        $snapshot = $review->toArray();

        $this->deleteStoredImage($review->image_url);
        $review->delete();

        $this->audit->record(
            $request->user(),
            'review.deleted',
            Review::class,
            $id,
            $snapshot,
            null,
        );

        return $this->success(null, 'Ulasan dihapus.');
    }

    private function deleteStoredImage(?string $imageUrl): void
    {
        if ($imageUrl === null) {
            return;
        }

        $marker = '/storage/';
        $pos = strpos($imageUrl, $marker);
        if ($pos === false) {
            return;
        }

        $path = substr($imageUrl, $pos + strlen($marker));
        if (str_starts_with($path, 'reviews/')) {
            Storage::disk('public')->delete($path);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function present(Review $review): array
    {
        return [
            'id' => $review->id,
            'rating' => $review->rating,
            'body' => $review->body,
            'image_url' => $review->image_url,
            'status' => $review->status->value,
            'order_item_id' => $review->order_item_id,
            'user' => $review->user !== null ? [
                'id' => $review->user->id,
                'name' => $review->user->name,
                'email' => $review->user->email,
            ] : null,
            'product' => $review->product !== null ? [
                'id' => $review->product->id,
                'name' => $review->product->name,
                'slug' => $review->product->slug,
            ] : null,
            'created_at' => $review->created_at?->toISOString(),
            'updated_at' => $review->updated_at?->toISOString(),
        ];
    }
}
