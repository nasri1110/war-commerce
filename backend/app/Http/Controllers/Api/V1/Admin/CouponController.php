<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Coupon;
use App\Services\AuditLogService;
use App\Traits\ApiResponse;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class CouponController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly AuditLogService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);

        $query = Coupon::query()->latest('id');

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            // Pencarian kode case-insensitive yang portabel (LOWER di
            // kedua sisi untuk SQLite/PostgreSQL); wildcard LIKE
            // di-escape agar "_" pada kode kupon dicari apa adanya,
            // bukan sebagai pola satu karakter apa pun.
            $pattern = '%'.mb_strtolower(addcslashes($search, '%_\\')).'%';
            $query->whereRaw("LOWER(code) LIKE ? ESCAPE '\\'", [$pattern]);
        }

        return $this->paginated($query->paginate($validated['per_page'] ?? 15));
    }

    /**
     * Detail satu kupon untuk halaman edit terpisah
     * (/admin/coupons/{id}/edit).
     */
    public function show(int $id): JsonResponse
    {
        return $this->success(Coupon::query()->findOrFail($id));
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate($this->rules(required: true));

        $attributes = $this->normalizeAttributes($validated, null);
        $this->assertCodeAvailable($attributes['code']);

        try {
            $coupon = Coupon::create($attributes);
        } catch (QueryException $e) {
            if ($this->isUniqueViolation($e)) {
                throw new ApiException("Kode kupon \"{$attributes['code']}\" sudah digunakan.", 'COUPON_DUPLICATE', 422);
            }

            throw $e;
        }

        $this->audit->record($request->user(), 'coupon.created', Coupon::class, $coupon->id, null, $coupon->toArray());

        return $this->created($coupon->fresh(), 'Kupon berhasil dibuat.');
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $coupon = Coupon::query()->findOrFail($id);

        $validated = $request->validate($this->rules(required: false));

        $oldSnapshot = $coupon->toArray();
        $attributes = $this->normalizeAttributes($validated, $coupon);

        if (isset($attributes['code']) && $attributes['code'] !== $coupon->code) {
            $this->assertCodeAvailable($attributes['code'], $coupon->id);
        }

        // used_count adalah counter sistem (diubah checkout/release) dan
        // tidak pernah boleh diatur manual lewat API.
        unset($attributes['used_count']);

        try {
            $coupon->update($attributes);
        } catch (QueryException $e) {
            if ($this->isUniqueViolation($e)) {
                throw new ApiException('Kode kupon sudah digunakan kupon lain.', 'COUPON_DUPLICATE', 422);
            }

            throw $e;
        }

        $fresh = $coupon->fresh();
        $this->audit->record($request->user(), 'coupon.updated', Coupon::class, $coupon->id, $oldSnapshot, $fresh->toArray());

        return $this->success($fresh, 'Kupon diperbarui.');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $coupon = Coupon::query()->findOrFail($id);

        // Kupon yang sudah pernah dipakai tidak boleh dihapus agar riwayat
        // pemakaian dan snapshot order tetap dapat diaudit; nonaktifkan
        // (is_active = false) sebagai gantinya.
        if ((int) $coupon->used_count > 0 || $coupon->usages()->exists()) {
            throw new ApiException(
                "Kupon \"{$coupon->code}\" sudah pernah digunakan sehingga tidak dapat dihapus. Nonaktifkan kupon ini sebagai gantinya.",
                'COUPON_IN_USE',
                422,
            );
        }

        $oldSnapshot = $coupon->toArray();
        $coupon->delete();

        $this->audit->record($request->user(), 'coupon.deleted', Coupon::class, $id, $oldSnapshot, null);

        return $this->success(null, 'Kupon dihapus.');
    }

    /**
     * Aturan validasi dasar. Pemeriksaan lintas-field (value vs type,
     * max_discount hanya untuk percent, expires_at > starts_at) dilakukan
     * di normalizeAttributes() karena pada update nilai efektif adalah
     * gabungan input baru + nilai lama.
     */
    private function rules(bool $required): array
    {
        $req = $required ? 'required' : 'sometimes';

        return [
            'code' => [$req, 'string', 'max:50'],
            'type' => [$req, Rule::in([Coupon::TYPE_PERCENT, Coupon::TYPE_FIXED])],
            'value' => [$req, 'integer'],
            'min_purchase' => ['sometimes', 'integer', 'min:0'],
            'max_discount' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'quota' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'per_user_limit' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'starts_at' => ['sometimes', 'nullable', 'date'],
            'expires_at' => ['sometimes', 'nullable', 'date'],
            'is_active' => ['sometimes', 'boolean'],
            'applies_to' => ['sometimes', Rule::in([Coupon::APPLIES_ALL, Coupon::APPLIES_REGULAR_ONLY])],
        ];
    }

    /**
     * Normalisasi + validasi lintas-field. Mengembalikan atribut siap
     * simpan; pada update hanya field yang dikirim yang diubah.
     */
    private function normalizeAttributes(array $validated, ?Coupon $existing): array
    {
        $attributes = [];

        if (array_key_exists('code', $validated)) {
            $code = strtoupper(trim((string) $validated['code']));
            if (! preg_match('/^[A-Z0-9_-]+$/', $code)) {
                throw ValidationException::withMessages([
                    'code' => ['Kode kupon hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah.'],
                ]);
            }
            $attributes['code'] = $code;
        }

        foreach (['type', 'value', 'min_purchase', 'max_discount', 'quota', 'per_user_limit', 'starts_at', 'expires_at', 'is_active', 'applies_to'] as $field) {
            if (array_key_exists($field, $validated)) {
                $attributes[$field] = $validated[$field];
            }
        }

        // Nilai efektif untuk pemeriksaan lintas-field.
        $type = $attributes['type'] ?? $existing?->type;
        $value = array_key_exists('value', $attributes) ? (int) $attributes['value'] : ($existing ? (int) $existing->value : null);
        $maxDiscount = array_key_exists('max_discount', $attributes)
            ? $attributes['max_discount']
            : ($existing ? $existing->max_discount : null);

        if ($type === Coupon::TYPE_PERCENT) {
            if ($value === null || $value < 1 || $value > 100) {
                throw ValidationException::withMessages([
                    'value' => ['Nilai kupon persen harus antara 1 sampai 100.'],
                ]);
            }
        } elseif ($type === Coupon::TYPE_FIXED) {
            if ($value === null || $value <= 0) {
                throw ValidationException::withMessages([
                    'value' => ['Nilai kupon nominal harus lebih besar dari 0.'],
                ]);
            }
            if ($maxDiscount !== null) {
                throw ValidationException::withMessages([
                    'max_discount' => ['Batas maksimum diskon hanya berlaku untuk kupon persen.'],
                ]);
            }
            // Beralih dari percent ke fixed: cap lama tidak lagi relevan.
            if (array_key_exists('type', $attributes) && $existing && $existing->type === Coupon::TYPE_PERCENT && ! array_key_exists('max_discount', $attributes)) {
                $attributes['max_discount'] = null;
            }
        }

        $startsAt = array_key_exists('starts_at', $attributes) ? $attributes['starts_at'] : ($existing ? $existing->starts_at : null);
        $expiresAt = array_key_exists('expires_at', $attributes) ? $attributes['expires_at'] : ($existing ? $existing->expires_at : null);

        if ($startsAt !== null && $expiresAt !== null) {
            $start = $startsAt instanceof \DateTimeInterface ? $startsAt : new \DateTimeImmutable((string) $startsAt);
            $end = $expiresAt instanceof \DateTimeInterface ? $expiresAt : new \DateTimeImmutable((string) $expiresAt);
            if ($end <= $start) {
                throw ValidationException::withMessages([
                    'expires_at' => ['Tanggal berakhir harus setelah tanggal mulai.'],
                ]);
            }
        }

        return $attributes;
    }

    private function assertCodeAvailable(string $code, ?int $ignoreId = null): void
    {
        $exists = Coupon::query()
            ->where('code', $code)
            ->when($ignoreId !== null, fn ($q) => $q->where('id', '!=', $ignoreId))
            ->exists();

        if ($exists) {
            throw new ApiException("Kode kupon \"{$code}\" sudah digunakan.", 'COUPON_DUPLICATE', 422);
        }
    }

    private function isUniqueViolation(QueryException $e): bool
    {
        return in_array((string) $e->getCode(), ['23000', '23505'], true);
    }
}
