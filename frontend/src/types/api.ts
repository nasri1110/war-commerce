export type UserRole = 'owner' | 'admin' | 'user';
export type PaymentMethod = 'qris' | 'va' | 'cod' | 'store_credit' | 'manual_transfer';

/** Status verifikasi bukti transfer untuk pesanan Transfer Manual. */
export type ManualProofStatus = 'none' | 'pending' | 'rejected' | 'verified';

/**
 * Respons GET /payment-methods (publik): metode bayar yang aktif di toko
 * beserta rekening tujuan untuk Transfer Manual.
 */
export interface PaymentMethodsResponse {
  methods: {
    qris: boolean;
    va: boolean;
    manual_transfer: boolean;
    cod: boolean;
  };
  manual_bank: {
    bank_name: string;
    account_number: string;
    account_holder: string;
  };
}
export type OrderStatus =
  | 'pending_approval'
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'rejected';

export type WarCheckoutMode = 'direct' | 'approval';

export type RefundStatus = 'none' | 'pending' | 'processing' | 'completed' | 'failed';

/** Metode pengembalian dana: gateway (QRIS/VA), transfer manual, atau saldo toko. */
export type RefundMethod = 'gateway' | 'manual_transfer' | 'store_credit';

/** Rekening tujuan refund; nomor rekening datang termasking dari server. */
export interface RefundAccount {
  bank: string;
  account_number: string;
  account_name: string;
}

export type WalletTransactionType = 'credit' | 'debit';

export interface WalletTransaction {
  id: number;
  type: WalletTransactionType;
  /** Nominal selalu positif; arah transaksi ditentukan `type`. */
  amount: number;
  description: string;
  /** Saldo setelah transaksi (bila server menyertakannya). */
  balance_after?: number | null;
  order_number?: string | null;
  created_at: string;
}

/** Respons GET /wallet: saldo saat ini + riwayat transaksi terpaginasi. */
export interface Wallet {
  balance: number;
  transactions: WalletTransaction[];
}

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  role_label?: string;
  email_verified?: boolean;
  phone_verified?: boolean;
  phone_verified_at?: string | null;
  is_cod_blocked: boolean;
  cod_blocked_reason?: string | null;
  is_active: boolean;
  orders_count?: number;
  created_at?: string;
}

export interface UserAddress {
  id: number;
  label: string;
  recipient_name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  postal_code: string;
  full_address: string;
  is_default: boolean;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  products_count?: number;
}

export interface ProductVariant {
  id: number;
  product_id?: number;
  sku: string;
  name: string;
  price: number;
  weight_gram: number;
  stock_regular: number;
  is_active: boolean;
}

/**
 * Satu varian pada daftar stok menipis dari
 * GET /admin/products/low-stock (admin/owner). Ambangnya dikirim
 * terpisah di `meta.low_stock_threshold`.
 */
export interface LowStockVariant {
  id: number;
  sku: string;
  name: string;
  stock_regular: number;
  product: {
    id: number;
    name: string;
    slug: string;
    thumbnail_url: string | null;
  } | null;
}

export interface ProductImage {
  id: number;
  product_id?: number;
  url: string;
  sort_order: number;
}

export interface Product {
  id: number;
  category_id: number | null;
  category?: Category | null;
  name: string;
  slug: string;
  description: string | null;
  thumbnail_url: string | null;
  is_active: boolean;
  variants: ProductVariant[];
  images?: ProductImage[];
  /** Ringkasan ulasan visible (hanya pada detail produk). */
  review_summary?: ReviewSummary;
}

export interface ReviewSummary {
  average: number | null;
  count: number;
  distribution: Record<string, number>;
}

export interface PublicReview {
  id: number;
  rating: number;
  body: string | null;
  image_url: string | null;
  buyer_name: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface Review {
  id: number;
  user_id: number;
  product_id: number;
  order_item_id: number;
  rating: number;
  body: string | null;
  image_url: string | null;
  status: 'visible' | 'hidden';
  product?: { id: number; name: string; slug: string } | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface AdminReview {
  id: number;
  rating: number;
  body: string | null;
  image_url: string | null;
  status: 'visible' | 'hidden';
  order_item_id: number;
  user: { id: number; name: string; email: string } | null;
  product: { id: number; name: string; slug: string } | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface WarEventItem {
  id: number;
  war_price: number;
  allocated_stock: number;
  remaining_stock: number;
  max_qty_per_user: number;
  product_variant: {
    id: number;
    sku: string;
    name: string;
    regular_price?: number;
    price?: number;
    weight_gram: number;
    product: {
      id: number;
      name: string;
      slug: string;
      thumbnail_url: string | null;
      images?: ProductImage[];
    };
  };
}

export interface WarEvent {
  id: number;
  title: string;
  slug: string;
  description: string | null;
  banner_url: string | null;
  start_at: string;
  end_at: string;
  allow_cod: boolean;
  checkout_mode: WarCheckoutMode;
  payment_timeout_minutes: number;
  status: 'draft' | 'scheduled' | 'active' | 'ended';
  is_live_now?: boolean;
  items: WarEventItem[];
}

export interface CartItem {
  id: number;
  qty: number;
  unit_price: number;
  line_total: number;
  is_war_item: boolean;
  max_qty_per_user: number | null;
  available_stock: number;
  product: {
    id: number;
    name: string;
    slug: string;
    thumbnail_url: string | null;
  };
  variant: {
    id: number;
    sku: string;
    name: string;
    weight_gram: number;
  };
  war_event: {
    id: number;
    title: string;
    slug: string;
    war_event_item_id: number;
    is_live: boolean;
    allow_cod: boolean;
    checkout_mode: WarCheckoutMode;
  } | null;
}

export interface CartSummary {
  id: number;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  total_weight_gram: number;
  has_war_items: boolean;
  war_allows_cod: boolean;
}

export interface ShippingOption {
  courier_code: string;
  courier_service: string;
  label: string;
  cost: number;
  supports_cod: boolean;
  billable_kg: number;
}

export interface PaymentRecord {
  id: number;
  gateway: string;
  external_id: string | null;
  payment_type: PaymentMethod;
  bank_code: string | null;
  va_number: string | null;
  qris_string: string | null;
  qris_url: string | null;
  amount: number;
  status: string;
  expires_at: string | null;
  paid_at: string | null;
}

export interface OrderItemRecord {
  id: number;
  product_variant_id: number;
  war_event_item_id: number | null;
  product_name_snapshot: string;
  variant_name_snapshot: string;
  unit_price: number;
  qty: number;
  line_total: number;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  /** ISO timestamp saat status tersebut mulai berlaku. */
  at: string | null;
}

export interface Order {
  id: number;
  order_number: string;
  user_id: number;
  user?: Pick<User, 'id' | 'name' | 'email' | 'phone'>;
  war_event_id: number | null;
  war_event?: { id: number; title: string; slug: string } | null;
  shipping_address_snapshot: UserAddress;
  courier_code: string;
  courier_service: string;
  shipping_cost: number;
  subtotal: number;
  service_fee: number;
  total_amount: number;
  coupon_id?: number | null;
  coupon_code?: string | null;
  discount_amount?: number;
  /** Saldo toko yang dipakai untuk membayar pesanan ini (0 bila tidak memakai). */
  store_credit_used?: number;
  refund_status?: RefundStatus;
  refund_amount?: number | null;
  refund_method?: RefundMethod | null;
  refund_reference?: string | null;
  refunded_at?: string | null;
  refund_account?: RefundAccount | null;
  /** Rekening tujuan refund sebagai field datar dari API (nomor termasking ****1234). */
  refund_account_bank?: string | null;
  refund_account_number_masked?: string | null;
  refund_account_name?: string | null;
  /** Alasan kegagalan refund terakhir (hanya tampil saat refund_status = failed). */
  refund_failure_reason?: string | null;
  payment_method: PaymentMethod;
  /** Status bukti transfer (hanya relevan untuk payment_method manual_transfer). */
  manual_proof_status?: ManualProofStatus;
  /** URL gambar bukti transfer yang diunggah pembeli. */
  manual_proof_url?: string | null;
  manual_proof_uploaded_at?: string | null;
  /** Alasan penolakan bukti terakhir dari admin (saat manual_proof_status = rejected). */
  manual_proof_rejection_reason?: string | null;
  status: OrderStatus;
  tracking_number: string | null;
  notes: string | null;
  rejection_reason?: string | null;
  approval_queue_position?: number;
  /** Riwayat transisi status terurut kronologis (hanya pada detail pesanan pembeli). */
  timeline?: OrderTimelineEntry[];
  expires_at: string | null;
  paid_at: string | null;
  shipped_at: string | null;
  completed_at: string | null;
  created_at: string;
  items: OrderItemRecord[];
  payment?: PaymentRecord | null;
}

export interface StoreSettings {
  /** Nama toko sebagai pengirim pada label kirim. */
  store_name: string;
  /** Alamat toko sebagai pengirim pada label kirim. */
  store_address: string;
  payment_timeout_minutes: number;
  cod_enabled_global: boolean;
  cod_allowed_during_war: boolean;
  require_phone_verification_for_war: boolean;
  cod_max_amount: number;
  service_fee_qris_percent: number;
  service_fee_va_flat: number;
  default_shipping_flat_rate: number;
  /** Ambang peringatan stok menipis per varian; 0 = nonaktif. */
  low_stock_threshold: number;
  /** Toggle metode pembayaran yang tampil di checkout. */
  payment_qris_enabled: boolean;
  payment_va_enabled: boolean;
  payment_manual_transfer_enabled: boolean;
  payment_cod_enabled: boolean;
  /** Rekening toko tujuan Transfer Manual (tampil ke pembeli). */
  manual_bank_name: string;
  manual_bank_account_number: string;
  manual_bank_account_holder: string;
  /** Batas waktu bayar khusus Transfer Manual (menit). */
  manual_transfer_timeout_minutes: number;
}

export interface OwnerAnalytics {
  summary: {
    registered_customers: number;
    total_orders: number;
    paid_orders: number;
    expired_orders: number;
    cancelled_orders: number;
    conversion_rate_percent: number;
    paid_revenue: number;
    pending_revenue: number;
  };
  payment_breakdown: Array<{
    payment_method: PaymentMethod;
    total_orders: number;
    total_amount: number;
  }>;
  war_events: Array<{
    id: number;
    title: string;
    status: string;
    items_count: number;
    total_allocated_stock: number;
    total_remaining_stock: number;
  }>;
}

export interface NotificationData {
  title?: string;
  message?: string;
  /** Tujuan klik notifikasi, relatif terhadap aplikasi (mis. `/orders/WD-1` atau `/admin`). */
  url?: string | null;
  order_number?: string | null;
  [key: string]: unknown;
}

export interface NotificationItem {
  // Laravel Database Notifications memakai UUID string; dukung juga id numerik.
  id: string | number;
  type: string;
  data: NotificationData;
  read_at: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  action: string;
  subject_type: string;
  subject_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  actor: { id: number; name: string; email: string; role: UserRole } | null;
}

export interface WishlistProductSummary {
  id: number;
  name: string;
  slug: string;
  thumbnail_url: string | null;
  is_active: boolean;
  category?: Category | null;
  /** Harga varian aktif termurah; null bila tidak ada varian aktif. */
  min_price: number | null;
  /** Total stok varian aktif. */
  total_stock: number;
  variants: Array<{
    id: number;
    name: string;
    price: number;
    stock_regular: number;
    is_active: boolean;
  }>;
}

export interface WishlistItem {
  id: number;
  product_id: number;
  created_at: string | null;
  product: WishlistProductSummary;
}

export type CouponType = 'percent' | 'fixed';
export type CouponAppliesTo = 'all' | 'regular_only';

export interface Coupon {
  id: number;
  code: string;
  type: CouponType;
  value: number;
  min_purchase: number;
  max_discount: number | null;
  quota: number | null;
  used_count: number;
  per_user_limit: number | null;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
  applies_to: CouponAppliesTo;
  created_at?: string;
  updated_at?: string;
}

export interface CouponPreview {
  valid: boolean;
  code: string;
  discount_amount: number;
  subtotal: number;
  new_subtotal: number;
  message: string;
}

/** Satu baris isi paket pada label kirim. */
export interface ShippingLabelItem {
  product_name: string;
  variant_name: string;
  sku: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
  /** Berat per unit (gram) dari varian produk. */
  weight_gram: number;
  total_weight_gram: number;
}

/**
 * Data label kirim / invoice ringkas dari
 * GET /admin/orders/{id}/shipping-label (admin/owner).
 */
export interface ShippingLabel {
  order_id: number;
  order_number: string;
  order_date: string | null;
  status: OrderStatus;
  sender: {
    name: string;
    address: string;
  };
  recipient: {
    name: string;
    phone: string;
    full_address: string;
    district: string;
    city: string;
    province: string;
    postal_code: string;
    /** Alamat lengkap satu baris siap tampil di label. */
    address_line: string;
  };
  courier: {
    code: string;
    service: string;
    label: string;
  };
  tracking_number: string | null;
  total_weight_gram: number;
  /** Berat tertagih kurir (kg, pembulatan ke atas, min. 1). */
  billable_weight_kg: number;
  item_count: number;
  items: ShippingLabelItem[];
  payment: {
    method: PaymentMethod;
    method_label: string;
    is_cod: boolean;
    /** Nominal yang ditagih kurir saat COD; null untuk non-COD. */
    cod_amount_due: number | null;
  };
  totals: {
    subtotal: number;
    discount_amount: number;
    coupon_code: string | null;
    shipping_cost: number;
    service_fee: number;
    store_credit_used: number;
    total_amount: number;
  };
  notes: string | null;
}

/** Respons POST /admin/orders/shipping-labels (batch). */
export interface ShippingLabelBatch {
  labels: ShippingLabel[];
  rejected: Array<{
    order_id: number;
    error_code: string;
    message: string;
  }>;
}
