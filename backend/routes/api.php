<?php

use App\Http\Controllers\Api\V1\AddressController;
use App\Http\Controllers\Api\V1\Admin\CategoryController as AdminCategoryController;
use App\Http\Controllers\Api\V1\Admin\OrderController as AdminOrderController;
use App\Http\Controllers\Api\V1\Admin\ProductController as AdminProductController;
use App\Http\Controllers\Api\V1\Admin\UserController as AdminUserController;
use App\Http\Controllers\Api\V1\Admin\WarApprovalController as AdminWarApprovalController;
use App\Http\Controllers\Api\V1\Admin\WarEventController as AdminWarEventController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CartController;
use App\Http\Controllers\Api\V1\CatalogController;
use App\Http\Controllers\Api\V1\CheckoutController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\OrderController;
use App\Http\Controllers\Api\V1\PhoneVerificationController;
use App\Http\Controllers\Api\V1\Owner\AdminAccountController;
use App\Http\Controllers\Api\V1\Owner\AnalyticsController;
use App\Http\Controllers\Api\V1\Owner\AuditLogController;
use App\Http\Controllers\Api\V1\Owner\SettingController;
use App\Http\Controllers\Api\V1\ShippingController;
use App\Http\Controllers\Api\V1\WebhookController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json([
    'success' => true,
    'service' => 'wardrop-api',
    'meta' => ['server_time' => now()->toISOString()],
]));

// Public Storefront & War Catalog
Route::get('/products', [CatalogController::class, 'products']);
Route::get('/products/{slug}', [CatalogController::class, 'productDetail']);
Route::get('/war-events', [CatalogController::class, 'warEvents']);
Route::get('/war-events/{slug}', [CatalogController::class, 'warEventDetail']);

// Auth Endpoints (Rate Limited)
Route::prefix('auth')->group(function (): void {
    Route::middleware('throttle:auth')->group(function (): void {
        Route::post('/register', [AuthController::class, 'register']);
        Route::post('/login', [AuthController::class, 'login']);
        Route::post('/verify-otp', [AuthController::class, 'verifyOtp']);
        Route::post('/reset-password', [AuthController::class, 'resetPassword']);
    });

    Route::middleware('throttle:otp')->group(function (): void {
        Route::post('/resend-otp', [AuthController::class, 'resendOtp']);
        Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
    });
});

// Payment Gateway Webhook (Signature verified internally)
Route::post('/webhooks/midtrans', [WebhookController::class, 'midtrans']);

// Authenticated Routes (All Roles)
Route::middleware(['auth:sanctum', 'verified.active'])->group(function (): void {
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
    Route::post('/checkout', [CheckoutController::class, 'store'])->middleware('throttle:checkout');

    Route::get('/orders', [OrderController::class, 'index']);
    Route::get('/orders/{orderNumber}', [OrderController::class, 'show']);
    Route::post('/orders/{orderNumber}/simulate-pay', [OrderController::class, 'simulatePay']);

    // Notifikasi in-app (hanya milik user login)
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
    Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead']);
    Route::post('/notifications/{id}/read', [NotificationController::class, 'markRead']);

    // Admin & Owner Operations
    Route::prefix('admin')->middleware('role:admin,owner')->group(function (): void {
        Route::get('/categories', [AdminCategoryController::class, 'index']);
        Route::post('/categories', [AdminCategoryController::class, 'store']);
        Route::put('/categories/{id}', [AdminCategoryController::class, 'update']);
        Route::delete('/categories/{id}', [AdminCategoryController::class, 'destroy']);
        Route::get('/products', [AdminProductController::class, 'index']);
        Route::post('/products', [AdminProductController::class, 'store']);
        Route::post('/products/upload-image', [AdminProductController::class, 'uploadImage']);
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
        Route::post('/orders/{id}/approve', [AdminWarApprovalController::class, 'approve']);
        Route::post('/orders/{id}/reject', [AdminWarApprovalController::class, 'reject']);
        Route::patch('/orders/{id}/status', [AdminOrderController::class, 'updateStatus']);
        Route::post('/orders/{id}/ship', [AdminOrderController::class, 'ship']);

        Route::get('/users', [AdminUserController::class, 'index']);
        Route::patch('/users/{id}/cod-block', [AdminUserController::class, 'toggleCodBlock']);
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
