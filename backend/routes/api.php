<?php

use App\Http\Controllers\Api\V1\AddressController;
use App\Http\Controllers\Api\V1\Admin\CategoryController as AdminCategoryController;
use App\Http\Controllers\Api\V1\Admin\CouponController as AdminCouponController;
use App\Http\Controllers\Api\V1\Admin\DashboardController as AdminDashboardController;
use App\Http\Controllers\Api\V1\Admin\OrderController as AdminOrderController;
use App\Http\Controllers\Api\V1\Admin\ProductController as AdminProductController;
use App\Http\Controllers\Api\V1\Admin\ReviewController as AdminReviewController;
use App\Http\Controllers\Api\V1\Admin\UserController as AdminUserController;
use App\Http\Controllers\Api\V1\Admin\WarApprovalController as AdminWarApprovalController;
use App\Http\Controllers\Api\V1\Admin\WarEventController as AdminWarEventController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CartController;
use App\Http\Controllers\Api\V1\CatalogController;
use App\Http\Controllers\Api\V1\CheckoutController;
use App\Http\Controllers\Api\V1\CouponController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\OrderController;
use App\Http\Controllers\Api\V1\PaymentMethodController;
use App\Http\Controllers\Api\V1\PhoneVerificationController;
use App\Http\Controllers\Api\V1\ReviewController;
use App\Http\Controllers\Api\V1\Owner\AdminAccountController;
use App\Http\Controllers\Api\V1\Owner\AnalyticsController;
use App\Http\Controllers\Api\V1\Owner\AuditLogController;
use App\Http\Controllers\Api\V1\Owner\SettingController;
use App\Http\Controllers\Api\V1\ShippingController;
use App\Http\Controllers\Api\V1\WalletController;
use App\Http\Controllers\Api\V1\WebhookController;
use App\Http\Controllers\Api\V1\WishlistController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json([
    'success' => true,
    'service' => 'wardrop-api',
    'meta' => ['server_time' => now()->toISOString()],
]));

// Public Storefront & War Catalog
Route::get('/payment-methods', [PaymentMethodController::class, 'index']);
Route::get('/categories', [CatalogController::class, 'categories']);
Route::get('/products', [CatalogController::class, 'products']);
Route::get('/products/{slug}', [CatalogController::class, 'productDetail']);
Route::get('/products/{slug}/reviews', [ReviewController::class, 'productReviews']);
Route::get('/war-events', [CatalogController::class, 'warEvents']);
Route::get('/war-events/{slug}', [CatalogController::class, 'warEventDetail']);

// Auth Endpoints (Rate Limited)
Route::prefix('auth')->group(function (): void {
    Route::middleware('throttle:auth')->group(function (): void {
        Route::post('/register', [AuthController::class, 'register']);
        Route::post('/login', [AuthController::class, 'login']);
        Route::post('/verify-otp', [AuthController::class, 'verifyOtp']);
        Route::post('/reset-password', [AuthController::class, 'resetPassword']);
        // Refresh token dicek manual di controller (tanpa guard
        // auth:sanctum) agar reuse detection bisa mengenali refresh
        // token yang sudah dirotasi.
        Route::post('/refresh', [AuthController::class, 'refresh']);
    });

    Route::middleware('throttle:otp')->group(function (): void {
        Route::post('/resend-otp', [AuthController::class, 'resendOtp']);
        Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
    });
});

// Payment Gateway Webhook (Signature verified internally)
Route::post('/webhooks/midtrans', [WebhookController::class, 'midtrans']);

// Authenticated Routes (All Roles)
// token.access: refresh token (ability token:refresh saja) ditolak —
// hanya access token yang boleh mengakses API biasa.
Route::middleware(['auth:sanctum', 'token.access', 'verified.active'])->group(function (): void {
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::post('/auth/logout-all', [AuthController::class, 'logoutAll']);

    Route::get('/me', [AuthController::class, 'me']);
    Route::put('/me', [AuthController::class, 'updateProfile']);
    Route::put('/me/password', [AuthController::class, 'updatePassword']);

    // Verifikasi nomor HP via OTP (dikirim ke nomor terdaftar)
    Route::middleware('throttle:phone-otp')->group(function (): void {
        Route::post('/phone/send-otp', [PhoneVerificationController::class, 'sendOtp']);
        Route::post('/phone/verify-otp', [PhoneVerificationController::class, 'verifyOtp']);
    });

    Route::get('/addresses', [AddressController::class, 'index']);
    Route::post('/addresses', [AddressController::class, 'store']);
    Route::put('/addresses/{id}', [AddressController::class, 'update']);
    Route::delete('/addresses/{id}', [AddressController::class, 'destroy']);

    // Customer Cart, Shipping & War Checkout
    Route::get('/cart', [CartController::class, 'index']);
    Route::post('/cart/items', [CartController::class, 'addItem']);
    Route::patch('/cart/items/{id}', [CartController::class, 'updateItem']);
    Route::delete('/cart/items/{id}', [CartController::class, 'removeItem']);
    Route::delete('/cart', [CartController::class, 'clear']);

    Route::post('/shipping/rates', [ShippingController::class, 'rates']);
    Route::post('/coupons/preview', [CouponController::class, 'preview'])->middleware('throttle:20,1');
    Route::post('/checkout', [CheckoutController::class, 'store'])->middleware('throttle:checkout');

    Route::get('/orders', [OrderController::class, 'index']);
    Route::get('/orders/{orderNumber}', [OrderController::class, 'show']);
    Route::post('/orders/{orderNumber}/simulate-pay', [OrderController::class, 'simulatePay']);
    Route::post('/orders/{orderNumber}/payment-proof', [OrderController::class, 'uploadPaymentProof'])->middleware('throttle:20,1');
    Route::get('/orders/{orderNumber}/payment-proof', [OrderController::class, 'paymentProof']);
    Route::post('/orders/{orderNumber}/refund-account', [OrderController::class, 'refundAccount']);
    Route::post('/orders/{orderNumber}/refund-choice', [OrderController::class, 'refundChoice']);

    // Saldo toko (store credit) pembeli
    Route::get('/wallet', [WalletController::class, 'index']);

    // Notifikasi in-app (hanya milik user login)
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
    Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead']);
    Route::post('/notifications/{id}/read', [NotificationController::class, 'markRead']);

    // Ulasan produk (hanya untuk item pesanan milik sendiri yang sudah dikirim)
    Route::get('/reviews/mine', [ReviewController::class, 'mine']);
    Route::post('/reviews/upload-image', [ReviewController::class, 'uploadImage'])->middleware('throttle:20,1');
    Route::post('/reviews', [ReviewController::class, 'store']);
    Route::put('/reviews/{id}', [ReviewController::class, 'update']);
    Route::delete('/reviews/{id}', [ReviewController::class, 'destroy']);

    // Wishlist (hanya milik user login, tambah/hapus idempoten)
    Route::get('/wishlist', [WishlistController::class, 'index']);
    Route::get('/wishlist/ids', [WishlistController::class, 'ids']);
    Route::post('/wishlist/items', [WishlistController::class, 'store']);
    Route::delete('/wishlist/items/{productId}', [WishlistController::class, 'destroy'])->whereNumber('productId');

    // Admin & Owner Operations
    Route::prefix('admin')->middleware('role:admin,owner')->group(function (): void {
        Route::get('/dashboard', [AdminDashboardController::class, 'index']);
        Route::get('/categories', [AdminCategoryController::class, 'index']);
        Route::get('/categories/{id}', [AdminCategoryController::class, 'show']);
        Route::post('/categories', [AdminCategoryController::class, 'store']);
        Route::put('/categories/{id}', [AdminCategoryController::class, 'update']);
        Route::delete('/categories/{id}', [AdminCategoryController::class, 'destroy']);
        Route::get('/coupons', [AdminCouponController::class, 'index']);
        Route::get('/coupons/{id}', [AdminCouponController::class, 'show']);
        Route::post('/coupons', [AdminCouponController::class, 'store']);
        Route::put('/coupons/{id}', [AdminCouponController::class, 'update']);
        Route::delete('/coupons/{id}', [AdminCouponController::class, 'destroy']);
        Route::get('/products', [AdminProductController::class, 'index']);
        Route::post('/products', [AdminProductController::class, 'store']);
        Route::post('/products/upload-image', [AdminProductController::class, 'uploadImage'])->middleware('throttle:30,1');
        // Harus terdaftar sebelum /products/{id} agar "low-stock" tidak
        // tertangkap sebagai id produk.
        Route::get('/products/low-stock', [AdminProductController::class, 'lowStock']);
        Route::get('/products/{id}', [AdminProductController::class, 'show']);
        Route::put('/products/{id}', [AdminProductController::class, 'update']);
        Route::delete('/products/{id}', [AdminProductController::class, 'destroy']);

        Route::get('/war-events', [AdminWarEventController::class, 'index']);
        Route::post('/war-events', [AdminWarEventController::class, 'store']);
        Route::put('/war-events/{id}', [AdminWarEventController::class, 'update']);
        Route::delete('/war-events/{id}', [AdminWarEventController::class, 'destroy']);
        Route::post('/war-events/{id}/sync-redis', [AdminWarEventController::class, 'syncRedis']);
        Route::get('/war-events/{id}/approvals', [AdminWarApprovalController::class, 'index']);

        Route::get('/orders', [AdminOrderController::class, 'index']);
        Route::get('/orders/{id}/shipping-label', [AdminOrderController::class, 'shippingLabel']);
        Route::get('/orders/{id}/payment-proof', [AdminOrderController::class, 'paymentProof']);
        Route::post('/orders/shipping-labels', [AdminOrderController::class, 'shippingLabels']);
        Route::get('/orders/export', [AdminOrderController::class, 'export']);
        Route::post('/orders/{id}/approve', [AdminWarApprovalController::class, 'approve']);
        Route::post('/orders/{id}/reject', [AdminWarApprovalController::class, 'reject']);
        Route::patch('/orders/{id}/status', [AdminOrderController::class, 'updateStatus']);
        Route::post('/orders/{id}/confirm-manual-payment', [AdminOrderController::class, 'confirmManualPayment']);
        Route::post('/orders/{id}/reject-manual-proof', [AdminOrderController::class, 'rejectManualProof']);
        Route::post('/orders/{id}/ship', [AdminOrderController::class, 'ship']);
        Route::post('/orders/{id}/refund', [AdminOrderController::class, 'refund']);

        Route::get('/users', [AdminUserController::class, 'index']);
        Route::patch('/users/{id}/cod-block', [AdminUserController::class, 'toggleCodBlock']);

        Route::get('/reviews', [AdminReviewController::class, 'index']);
        Route::patch('/reviews/{id}/moderate', [AdminReviewController::class, 'moderate']);
        Route::delete('/reviews/{id}', [AdminReviewController::class, 'destroy']);
    });

    // Owner Exclusive Endpoints
    Route::prefix('owner')->middleware('role:owner')->group(function (): void {
        Route::get('/analytics', [AnalyticsController::class, 'index']);
        Route::get('/admins', [AdminAccountController::class, 'index']);
        Route::post('/admins', [AdminAccountController::class, 'store']);
        Route::patch('/admins/{id}/toggle-active', [AdminAccountController::class, 'toggleActive']);
        Route::get('/audit-logs', [AuditLogController::class, 'index']);
        Route::get('/settings', [SettingController::class, 'index']);
        Route::put('/settings', [SettingController::class, 'update']);
    });
});
