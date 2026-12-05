<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\WalletService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WalletController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly WalletService $wallet) {}

    /**
     * Saldo toko pembeli + riwayat mutasi (terbaru dulu, paginated).
     */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:5', 'max:100'],
        ]);

        $user = $request->user();

        $transactions = $user->walletTransactions()
            ->with('order:id,order_number')
            ->latest('id')
            ->paginate($validated['per_page'] ?? 15);

        return $this->success([
            'store_credit_balance' => $this->wallet->balance($user),
            'transactions' => $transactions,
        ], 'Saldo toko berhasil dimuat.', 200, [
            'pagination' => [
                'current_page' => $transactions->currentPage(),
                'last_page' => $transactions->lastPage(),
                'per_page' => $transactions->perPage(),
                'total' => $transactions->total(),
                'from' => $transactions->firstItem(),
                'to' => $transactions->lastItem(),
            ],
        ]);
    }
}
