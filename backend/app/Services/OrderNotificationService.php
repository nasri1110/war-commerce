<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\User;
use App\Notifications\AdminManualProofUploaded;
use App\Notifications\AdminNewApprovalQueue;
use App\Notifications\BuyerManualProofRejected;
use App\Notifications\BuyerOrderApproved;
use App\Notifications\BuyerOrderExpired;
use App\Notifications\BuyerOrderPaid;
use App\Notifications\BuyerOrderRefund;
use App\Notifications\BuyerOrderRejected;
use App\Notifications\BuyerOrderShipped;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification as NotificationFacade;
use Throwable;

/**
 * Satu pintu pengiriman notifikasi pesanan. Setiap metode menelan
 * kegagalan pengiriman (dicatat ke log) agar transaksi utama —
 * checkout, approve, pembayaran, pengiriman — tidak pernah gagal
 * hanya karena notifikasi bermasalah.
 */
class OrderNotificationService
{
    public function notifyAdminsNewApproval(Order $order): void
    {
        $this->safely('admin_new_approval_queue', $order, function () use ($order): void {
            $staff = User::query()
                ->whereIn('role', [UserRole::Admin->value, UserRole::Owner->value])
                ->where('is_active', true)
                ->get();

            if ($staff->isNotEmpty()) {
                NotificationFacade::send($staff, new AdminNewApprovalQueue($order));
            }
        });
    }

    /**
     * Bukti transfer manual baru menunggu konfirmasi: beri tahu
     * semua admin + owner aktif (pola notifyAdminsNewApproval).
     */
    public function notifyAdminsManualProofUploaded(Order $order): void
    {
        $this->safely('admin_manual_proof_uploaded', $order, function () use ($order): void {
            $staff = User::query()
                ->whereIn('role', [UserRole::Admin->value, UserRole::Owner->value])
                ->where('is_active', true)
                ->get();

            if ($staff->isNotEmpty()) {
                NotificationFacade::send($staff, new AdminManualProofUploaded($order));
            }
        });
    }

    public function notifyBuyerManualProofRejected(Order $order): void
    {
        $this->notifyBuyer('manual_proof_rejected', $order, new BuyerManualProofRejected($order));
    }

    public function notifyBuyerApproved(Order $order): void
    {
        $this->notifyBuyer('order_approved', $order, new BuyerOrderApproved($order));
    }

    public function notifyBuyerRejected(Order $order): void
    {
        $this->notifyBuyer('order_rejected', $order, new BuyerOrderRejected($order));
    }

    public function notifyBuyerPaid(Order $order): void
    {
        $this->notifyBuyer('order_paid', $order, new BuyerOrderPaid($order));
    }

    public function notifyBuyerExpiredOrCancelled(Order $order, OrderStatus $finalStatus): void
    {
        $event = $finalStatus === OrderStatus::Expired ? 'order_expired' : 'order_cancelled';

        $this->notifyBuyer($event, $order, new BuyerOrderExpired($order, $finalStatus));
    }

    public function notifyBuyerShipped(Order $order): void
    {
        $this->notifyBuyer('order_shipped', $order, new BuyerOrderShipped($order));
    }

    /**
     * Setiap perubahan status refund (processing/completed/failed)
     * dikirim in-app ke pembeli; email hanya saat completed (diatur
     * di BuyerOrderRefund::via).
     */
    public function notifyBuyerRefund(Order $order): void
    {
        $this->notifyBuyer(
            'order_refund_'.$order->refund_status->value,
            $order,
            new BuyerOrderRefund($order),
        );
    }

    private function notifyBuyer(string $event, Order $order, Notification $notification): void
    {
        $this->safely($event, $order, function () use ($order, $notification): void {
            $buyer = $order->user;

            if ($buyer !== null) {
                $buyer->notify($notification);
            }
        });
    }

    private function safely(string $event, Order $order, callable $send): void
    {
        try {
            $send();
        } catch (Throwable $e) {
            Log::warning('Gagal mengirim notifikasi pesanan.', [
                'event' => $event,
                'order_id' => $order->id,
                'order_number' => $order->order_number,
                'error' => $e->getMessage(),
            ]);
        }
    }
}
