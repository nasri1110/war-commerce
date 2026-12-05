<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\RefundStatus;
use App\Exceptions\ApiException;
use App\Models\Order;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;

/**
 * Export pesanan ke CSV untuk admin/owner.
 *
 * Query dibangun dari filter yang sama dengan daftar pesanan admin
 * (status, metode bayar, event rilis, pencarian) ditambah rentang
 * tanggal. Penulisan CSV dilakukan streaming per chunk agar export
 * besar tidak meledakkan memori.
 */
class OrderExportService
{
    /** Rentang tanggal maksimum yang boleh diexport sekaligus (hari). */
    public const MAX_RANGE_DAYS = 366;

    /** @var list<string> */
    public const HEADERS = [
        'Nomor Order',
        'Tanggal',
        'Nama Pembeli',
        'Email',
        'No HP',
        'Item',
        'Subtotal',
        'Diskon Kupon',
        'Ongkir',
        'Biaya Layanan',
        'Total',
        'Metode Bayar',
        'Status Order',
        'Status Pembayaran/Refund',
        'Kurir',
        'Resi',
        'Alamat Tujuan',
    ];

    /**
     * Normalisasi + validasi filter mentah dari query string.
     * Format tanggal divalidasi controller (date_format:Y-m-d);
     * di sini yang diperiksa adalah hubungan antar-tanggal dan
     * daftar status gabungan (param `statuses`).
     *
     * @param  array<string, mixed>  $input
     * @return array{status: ?string, statuses: ?list<string>, payment_method: ?string, war_event_id: ?int, search: ?string, date_from: ?Carbon, date_to: ?Carbon}
     */
    public function normalizeFilters(array $input): array
    {
        $statuses = null;
        if (! empty($input['statuses'])) {
            $statuses = array_values(array_filter(array_map(
                fn (string $s) => trim($s),
                explode(',', (string) $input['statuses']),
            )));
            foreach ($statuses as $status) {
                if (OrderStatus::tryFrom($status) === null) {
                    throw new ApiException(
                        "Status pesanan '{$status}' tidak dikenal.",
                        'INVALID_ORDER_STATUS',
                        422,
                    );
                }
            }
            if ($statuses === []) {
                $statuses = null;
            }
        }

        $dateFrom = ! empty($input['date_from']) ? Carbon::createFromFormat('Y-m-d', (string) $input['date_from'])->startOfDay() : null;
        $dateTo = ! empty($input['date_to']) ? Carbon::createFromFormat('Y-m-d', (string) $input['date_to'])->endOfDay() : null;

        if ($dateFrom !== null && $dateTo !== null) {
            if ($dateFrom->greaterThan($dateTo)) {
                throw new ApiException(
                    'Tanggal awal tidak boleh lebih besar dari tanggal akhir.',
                    'INVALID_EXPORT_DATE_RANGE',
                    422,
                );
            }
            if ($dateFrom->diffInDays($dateTo) > self::MAX_RANGE_DAYS) {
                throw new ApiException(
                    'Rentang tanggal export maksimal 1 tahun. Persempit rentangnya lalu coba lagi.',
                    'EXPORT_RANGE_TOO_LARGE',
                    422,
                );
            }
        }

        return [
            'status' => ! empty($input['status']) ? (string) $input['status'] : null,
            'statuses' => $statuses,
            'payment_method' => ! empty($input['payment_method']) ? (string) $input['payment_method'] : null,
            'war_event_id' => ! empty($input['war_event_id']) ? (int) $input['war_event_id'] : null,
            'search' => ! empty($input['search']) ? trim((string) $input['search']) : null,
            'date_from' => $dateFrom,
            'date_to' => $dateTo,
        ];
    }

    /**
     * Terapkan filter ternormalisasi ke query order. Dipakai bersama
     * oleh daftar pesanan admin dan export CSV agar keduanya selalu
     * konsisten.
     *
     * @param  array{status: ?string, statuses: ?list<string>, payment_method: ?string, war_event_id: ?int, search: ?string, date_from: ?Carbon, date_to: ?Carbon}  $filters
     */
    public function applyFilters(Builder $query, array $filters): Builder
    {
        if ($filters['status'] !== null) {
            $query->where('status', $filters['status']);
        }

        if ($filters['statuses'] !== null) {
            $query->whereIn('status', $filters['statuses']);
        }

        if ($filters['payment_method'] !== null) {
            $query->where('payment_method', $filters['payment_method']);
        }

        if ($filters['war_event_id'] !== null) {
            $query->where('war_event_id', $filters['war_event_id']);
        }

        if ($filters['date_from'] !== null) {
            $query->where('created_at', '>=', $filters['date_from']);
        }

        if ($filters['date_to'] !== null) {
            $query->where('created_at', '<=', $filters['date_to']);
        }

        if ($filters['search'] !== null && $filters['search'] !== '') {
            $term = '%'.$filters['search'].'%';
            $query->where(function (Builder $q) use ($term): void {
                $q->where('order_number', 'like', $term)
                    ->orWhereHas('user', function (Builder $u) use ($term): void {
                        $u->where('name', 'like', $term)
                            ->orWhere('email', 'like', $term)
                            ->orWhere('phone', 'like', $term);
                    });
            });
        }

        return $query;
    }

    /**
     * Query dasar export: relasi yang dibutuhkan kolom CSV dimuat
     * per chunk, urutan id menaik agar chunkById stabil.
     *
     * @param  array{status: ?string, statuses: ?list<string>, payment_method: ?string, war_event_id: ?int, search: ?string, date_from: ?Carbon, date_to: ?Carbon}  $filters
     */
    public function buildQuery(array $filters): Builder
    {
        $query = Order::query()
            ->with(['user:id,name,email,phone', 'items', 'payment'])
            ->orderBy('id');

        return $this->applyFilters($query, $filters);
    }

    /**
     * Tulis CSV ke stream yang diberikan (php://output saat streaming
     * response). Mengembalikan jumlah baris data (tanpa header).
     *
     * @param  resource  $output
     */
    public function streamCsv(Builder $query, $output): int
    {
        // BOM UTF-8 agar Excel membaca karakter Indonesia dengan benar.
        fwrite($output, "\xEF\xBB\xBF");
        fputcsv($output, self::HEADERS, ',', '"', '');

        $rows = 0;
        $query->chunkById(200, function ($orders) use ($output, &$rows): void {
            foreach ($orders as $order) {
                fputcsv($output, array_map(
                    fn ($value) => self::sanitizeCell($value),
                    $this->rowFor($order),
                ), ',', '"', '');
                $rows++;
            }
        });

        return $rows;
    }

    /**
     * Satu baris CSV untuk sebuah order. Nominal uang ditulis sebagai
     * angka bulat mentah (tanpa pemisah ribuan) agar bisa dijumlahkan
     * langsung di spreadsheet.
     *
     * @return list<string|int>
     */
    public function rowFor(Order $order): array
    {
        $snapshot = is_array($order->shipping_address_snapshot) ? $order->shipping_address_snapshot : [];

        $items = $order->items->map(function ($item): string {
            $label = (string) $item->product_name_snapshot;
            if (! empty($item->variant_name_snapshot)) {
                $label .= ' — '.$item->variant_name_snapshot;
            }

            return $label.' x'.(int) $item->qty;
        })->implode('; ');

        $paymentStatus = $order->payment?->status?->value ?? '';
        if ($order->refund_status !== null && $order->refund_status !== RefundStatus::None) {
            $paymentStatus = ($paymentStatus !== '' ? $paymentStatus.' / ' : '').'refund: '.$order->refund_status->value;
        }

        $addressParts = array_filter([
            $snapshot['recipient_name'] ?? null,
            $snapshot['full_address'] ?? null,
            $snapshot['district'] ?? null,
            $snapshot['city'] ?? null,
            $snapshot['province'] ?? null,
            $snapshot['postal_code'] ?? null,
        ], fn ($part) => $part !== null && trim((string) $part) !== '');

        $courier = trim((string) $order->courier_code.' '.(string) $order->courier_service);

        return [
            (string) $order->order_number,
            $order->created_at?->format('Y-m-d H:i:s') ?? '',
            (string) ($order->user?->name ?? ''),
            (string) ($order->user?->email ?? ''),
            (string) ($snapshot['phone'] ?? $order->user?->phone ?? ''),
            $items,
            (int) $order->subtotal,
            (int) $order->discount_amount,
            (int) $order->shipping_cost,
            (int) $order->service_fee,
            (int) $order->total_amount,
            strtoupper((string) ($order->payment_method?->value ?? '')),
            (string) ($order->status?->value ?? ''),
            $paymentStatus,
            $courier,
            (string) ($order->tracking_number ?? ''),
            preg_replace('/\s+/', ' ', implode(', ', array_map(fn ($p) => trim((string) $p), $addressParts))),
        ];
    }

    /**
     * Cegah CSV/formula injection: sel yang (setelah spasi awal) diawali
     * =, +, -, @, tab, atau CR diberi awalan apostrof agar spreadsheet
     * memperlakukannya sebagai teks, bukan rumus.
     */
    public static function sanitizeCell(mixed $value): string
    {
        $text = (string) ($value ?? '');

        if ($text === '') {
            return $text;
        }

        // Awalan tab/CR mentah juga berbahaya (spreadsheet bisa
        // mengabaikannya lalu membaca rumus sesudahnya).
        if (in_array($text[0], ["\t", "\r"], true)) {
            return "'".$text;
        }

        $firstMeaningful = ltrim($text, " \t");
        if ($firstMeaningful !== '' && in_array($firstMeaningful[0], ['=', '+', '-', '@'], true)) {
            return "'".$text;
        }

        return $text;
    }
}
