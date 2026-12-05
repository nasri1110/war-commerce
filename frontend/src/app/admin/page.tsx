'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  CheckCheck,
  Download,
  Hourglass,
  ImagePlus,
  Landmark,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  ShoppingBag,
  Tags,
  TicketPercent,
  Trash2,
  TriangleAlert,
  Truck,
  Undo2,
  UserCheck,
  Users,
  UserX,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch, ApiError, type PaginationMeta } from '@/lib/api';
import { downloadOrdersCsv } from '@/lib/exportCsv';
import { cn, formatDateTimeID, formatRupiah } from '@/lib/format';
import {
  buildProductPayload,
  emptyProductForm,
  emptyVariant,
  slugifyCategoryName,
  validateImageFile,
  validateProductForm,
  type VariantForm,
} from '@/lib/productForm';
import { buildCouponPayload, formatCouponValue, getCouponStatus } from '@/lib/coupon';
import {
  canRefund,
  describeRefundMethod,
  formatRefundAccount,
  getRefundAccount,
  needsRefundAccount,
  needsRefundChoice,
  refundMethodLabel,
} from '@/lib/refund';
import { getManualProofMeta, needsManualVerification } from '@/lib/manualPayment';
import { canPrintShippingLabel } from '@/lib/shippingLabel';
import { useAuth } from '@/context/AuthContext';
import { StatusBadge } from '@/components/StatusBadge';
import { RefundBadge } from '@/components/RefundBadge';
import { AdminReviewsPanel } from '@/components/AdminReviewsPanel';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmModal,
  DashboardSkeleton,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  ProgressBar,
  Select,
  Switch,
  Tabs,
  Textarea,
  Toast,
} from '@/components/ui';
import type { Category, Coupon, LowStockVariant, Order, Product, User, WarEvent } from '@/types/api';

type Tab = 'orders' | 'products' | 'categories' | 'war' | 'users' | 'reviews' | 'coupons';

const WAR_STATUS_TONE: Record<WarEvent['status'], 'neutral' | 'info' | 'success' | 'dark'> = {
  draft: 'neutral',
  scheduled: 'info',
  active: 'success',
  ended: 'dark',
};

const WAR_STATUS_LABEL: Record<WarEvent['status'], string> = {
  draft: 'Draft',
  scheduled: 'Terjadwal',
  active: 'Aktif',
  ended: 'Berakhir',
};

export default function AdminDashboardPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('orders');

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warEvents, setWarEvents] = useState<WarEvent[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [couponPage, setCouponPage] = useState(1);
  const [couponPerPage, setCouponPerPage] = useState(15);
  const [couponMeta, setCouponMeta] = useState<PaginationMeta | null>(null);
  // Opsi varian untuk form war: diambil terpisah (per_page besar) agar
  // dropdown tidak menyusut mengikuti halaman tabel produk.
  const [productOptions, setProductOptions] = useState<Product[]>([]);
  // Pagination + pencarian daftar produk.
  const [productPage, setProductPage] = useState(1);
  const [productPerPage, setProductPerPage] = useState(15);
  const [productMeta, setProductMeta] = useState<PaginationMeta | null>(null);
  // Total produk tanpa filter pencarian, untuk badge tab.
  const [productTotalAll, setProductTotalAll] = useState<number | null>(null);
  const [productSearchInput, setProductSearchInput] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [productsLoading, setProductsLoading] = useState(false);
  // Peringatan stok menipis: daftar varian dari endpoint low-stock
  // beserta ambangnya (untuk badge pada daftar produk). Threshold null
  // berarti belum/gagal dimuat: badge dan section disembunyikan.
  const [lowStockItems, setLowStockItems] = useState<LowStockVariant[]>([]);
  const [lowStockThreshold, setLowStockThreshold] = useState<number | null>(null);
  const [lowStockTotal, setLowStockTotal] = useState(0);
  // Pagination daftar lain (pesanan, customer, event rilis).
  const [orderPage, setOrderPage] = useState(1);
  const [orderPerPage, setOrderPerPage] = useState(15);
  const [orderMeta, setOrderMeta] = useState<PaginationMeta | null>(null);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerPerPage, setCustomerPerPage] = useState(20);
  const [customerMeta, setCustomerMeta] = useState<PaginationMeta | null>(null);
  const [warPage, setWarPage] = useState(1);
  const [warPerPage, setWarPerPage] = useState(15);
  const [warMeta, setWarMeta] = useState<PaginationMeta | null>(null);
  const [resiInputs, setResiInputs] = useState<Record<number, string>>({});
  // Pesanan terpilih untuk cetak label kirim batch.
  const [selectedLabelIds, setSelectedLabelIds] = useState<number[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('');
  // Filter pencarian + rentang tanggal pesanan (dipakai daftar & export CSV).
  const [orderSearchInput, setOrderSearchInput] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [exportingOrders, setExportingOrders] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Penjaga double-submit: klik ganda tidak boleh mengirim mutasi yang sama dua kali.
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const withBusy = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const [productForm, setProductForm] = useState(emptyProductForm);
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  // Upload gambar produk: URL manual tetap bisa ditambahkan sebagai alternatif.
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingImage(true);
    // Satu file gagal tidak boleh menghentikan file berikutnya, dan
    // gambar yang sudah terunggah tetap tinggal di galeri. Semua
    // kegagalan dikumpulkan lalu dilaporkan sekali di akhir.
    const failures: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const fileError = validateImageFile(file);
        if (fileError) {
          failures.push(fileError);
          continue;
        }
        try {
          const formData = new FormData();
          formData.append('image', file);
          const res = await apiFetch<{ url: string }>('/admin/products/upload-image', {
            method: 'POST',
            body: formData,
          });
          setProductForm((prev) => ({ ...prev, images: [...prev.images, res.data.url] }));
        } catch (err) {
          failures.push(
            `"${file.name}": ${err instanceof ApiError ? err.message : 'gagal diunggah.'}`,
          );
        }
      }
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
    if (failures.length > 0) {
      setError(
        failures.length === 1
          ? failures[0]
          : `${failures.length} gambar gagal diunggah: ${failures.join(' ')}`,
      );
    }
  };

  const handleAddImageUrl = () => {
    const url = imageUrlInput.trim();
    if (!url) return;
    setProductForm((prev) => ({ ...prev, images: [...prev.images, url] }));
    setImageUrlInput('');
  };

  const removeImage = (idx: number) =>
    setProductForm((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== idx) }));
  // Produk yang menunggu konfirmasi nonaktifkan lewat modal (pengganti window.confirm).
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);

  // Form kategori: slug kosong berarti dibuat otomatis dari nama oleh
  // backend; slugTouched menandai admin mengetik slug sendiri.
  const emptyCategoryForm = () => ({ name: '', slug: '' });
  const [categoryForm, setCategoryForm] = useState(emptyCategoryForm);
  const [categorySlugTouched, setCategorySlugTouched] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);

  // Form kupon: field numerik opsional disimpan sebagai string agar
  // kosong berarti null (tanpa batas) saat dikirim ke backend.
  type CouponForm = {
    code: string;
    type: 'percent' | 'fixed';
    value: string;
    min_purchase: string;
    max_discount: string;
    quota: string;
    per_user_limit: string;
    starts_at: string;
    expires_at: string;
    is_active: boolean;
    applies_to: 'all' | 'regular_only';
  };
  const emptyCouponForm = (): CouponForm => ({
    code: '',
    type: 'percent',
    value: '10',
    min_purchase: '0',
    max_discount: '',
    quota: '',
    per_user_limit: '',
    starts_at: '',
    expires_at: '',
    is_active: true,
    applies_to: 'all',
  });
  const [couponForm, setCouponForm] = useState<CouponForm>(emptyCouponForm);
  const [editingCouponId, setEditingCouponId] = useState<number | null>(null);
  const [couponToDelete, setCouponToDelete] = useState<Coupon | null>(null);

  type WarItemForm = {
    id?: number;
    product_variant_id: number;
    war_price: number;
    allocated_stock: number;
    max_qty_per_user: number;
  };

  const emptyWarItem = (): WarItemForm => ({
    product_variant_id: 0,
    war_price: 150000,
    allocated_stock: 25,
    max_qty_per_user: 1,
  });

  const emptyWarForm = () => ({
    title: '',
    description: '',
    start_at: '',
    end_at: '',
    allow_cod: false,
    checkout_mode: 'direct',
    payment_timeout_minutes: 15,
    status: 'active',
    items: [emptyWarItem()],
  });

  const [warForm, setWarForm] = useState(emptyWarForm);
  const [editingWarId, setEditingWarId] = useState<number | null>(null);
  // Antrean persetujuan admin (mode rilis approval): event yang sedang
  // dibuka panelnya, isi antrean FIFO, dan sisa stok dari meta endpoint.
  const [approvalEventId, setApprovalEventId] = useState<number | null>(null);
  const [approvalQueue, setApprovalQueue] = useState<Order[]>([]);
  const [approvalMeta, setApprovalMeta] = useState<PaginationMeta | null>(null);
  const [approvalEventItems, setApprovalEventItems] = useState<
    Array<{ id: number; allocated_stock: number; remaining_stock: number }>
  >([]);
  const [approvalPage, setApprovalPage] = useState(1);
  const [approvalPerPage, setApprovalPerPage] = useState(15);
  // Order yang menunggu konfirmasi penolakan + alasan opsionalnya.
  const [rejectTarget, setRejectTarget] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  // Event yang menunggu konfirmasi hapus lewat modal (pengganti window.confirm).
  const [warToDelete, setWarToDelete] = useState<WarEvent | null>(null);

  const toLocalInput = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // Daftar produk untuk dropdown varian di form war. Dipisah dari tabel
  // produk agar pilihan varian tidak terbatas halaman yang sedang dibuka.
  const loadProductOptions = useCallback(async () => {
    const res = await apiFetch<{ data: Product[] }>('/admin/products?per_page=100');
    const options = res.data.data || [];
    setProductOptions(options);

    const firstVariantId = options[0]?.variants[0]?.id || 0;
    setWarForm((prev) =>
      prev.items[0] && prev.items[0].product_variant_id === 0
        ? { ...prev, items: prev.items.map((it, i) => (i === 0 ? { ...it, product_variant_id: firstVariantId } : it)) }
        : prev,
    );
  }, []);

  // Nomor urut permintaan daftar produk: respons lama yang tiba
  // belakangan (ganti halaman cepat-cepat) tidak boleh menimpa yang baru.
  const productsRequestRef = useRef(0);

  const loadProducts = useCallback(async (page: number, perPage: number, search: string) => {
    const requestId = ++productsRequestRef.current;
    setProductsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
      if (search) params.set('search', search);
      const res = await apiFetch<{ data: Product[] }>(`/admin/products?${params.toString()}`);
      if (productsRequestRef.current !== requestId) return;
      const items = res.data.data || [];
      const meta = res.meta.pagination ?? null;

      // Halaman bisa menjadi kosong bila isinya berubah (mis. produk
      // diedit keluar dari filter pencarian); mundur satu halaman
      // daripada menampilkan daftar kosong yang membingungkan.
      if (items.length === 0 && meta && meta.total > 0 && page > 1) {
        setProductPage(page - 1);
        return;
      }

      setProducts(items);
      setProductMeta(meta);
      if (!search && meta) setProductTotalAll(meta.total);
    } catch (err) {
      if (productsRequestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar produk.');
    } finally {
      if (productsRequestRef.current === requestId) setProductsLoading(false);
    }
  }, []);

  // Daftar kategori dipakai tab Kategori dan dropdown form produk,
  // jadi dimuat terpisah agar bisa disegarkan setelah CRUD kategori.
  const loadCategories = useCallback(async () => {
    const res = await apiFetch<Category[]>('/admin/categories');
    setCategories(res.data || []);
  }, []);

  const loadCoupons = useCallback(async () => {
    const res = await apiFetch<{ data: Coupon[] }>(
      `/admin/coupons?page=${couponPage}&per_page=${couponPerPage}`,
    );
    const items = res.data.data || [];
    const meta = res.meta.pagination ?? null;
    if (items.length === 0 && meta && meta.total > 0 && couponPage > 1) {
      setCouponPage(couponPage - 1);
      return;
    }
    setCoupons(items);
    setCouponMeta(meta);
  }, [couponPage, couponPerPage]);

  // Penjaga urutan yang sama untuk pemuatan panel (pesanan/rilis/customer).
  const loadAllRequestRef = useRef(0);

  const loadAll = useCallback(async () => {
    const requestId = ++loadAllRequestRef.current;
    try {
      const orderParams = new URLSearchParams({
        page: String(orderPage),
        per_page: String(orderPerPage),
      });
      if (statusFilter) orderParams.set('status', statusFilter);
      if (orderSearch) orderParams.set('search', orderSearch);
      if (orderDateFrom) orderParams.set('date_from', orderDateFrom);
      if (orderDateTo) orderParams.set('date_to', orderDateTo);
      const [ordRes, , warRes, usrRes] = await Promise.all([
        apiFetch<{ data: Order[] }>(`/admin/orders?${orderParams.toString()}`),
        loadCategories(),
        apiFetch<{ data: WarEvent[] }>(`/admin/war-events?page=${warPage}&per_page=${warPerPage}`),
        apiFetch<{ data: User[] }>(`/admin/users?page=${customerPage}&per_page=${customerPerPage}`),
        loadProductOptions(),
        loadCoupons(),
      ]);
      if (loadAllRequestRef.current !== requestId) return;
      // Halaman rilis bisa menjadi kosong setelah event terakhir di
      // halaman itu dihapus; mundur satu halaman seperti daftar produk.
      const warItems = warRes.data.data || [];
      const warMetaRes = warRes.meta.pagination ?? null;
      if (warItems.length === 0 && warMetaRes && warMetaRes.total > 0 && warPage > 1) {
        setWarPage(warPage - 1);
        return;
      }
      setOrders(ordRes.data.data || []);
      setOrderMeta(ordRes.meta.pagination ?? null);
      setWarEvents(warItems);
      setWarMeta(warMetaRes);
      setCustomers(usrRes.data.data || []);
      setCustomerMeta(usrRes.meta.pagination ?? null);
    } catch (err) {
      if (loadAllRequestRef.current !== requestId) return;
      setError(err instanceof ApiError ? err.message : 'Gagal memuat panel admin.');
    }
  }, [statusFilter, orderSearch, orderDateFrom, orderDateTo, orderPage, orderPerPage, warPage, warPerPage, customerPage, customerPerPage, loadProductOptions, loadCategories, loadCoupons]);

  useEffect(() => {
    if (!isLoading) {
      if (!user || (user.role !== 'admin' && user.role !== 'owner')) {
        router.push('/');
        return;
      }
      loadAll();
    }
  }, [user, isLoading, router, loadAll]);

  // Daftar produk dimuat terpisah agar ganti halaman/pencarian tidak
  // memuat ulang seluruh panel.
  useEffect(() => {
    if (!isLoading && user && (user.role === 'admin' || user.role === 'owner')) {
      loadProducts(productPage, productPerPage, productSearch);
    }
  }, [user, isLoading, productPage, productPerPage, productSearch, loadProducts]);

  // Daftar stok menipis dimuat terpisah dengan pola yang sama.
  // Kegagalan muat tidak menampilkan error global: badge dan section
  // stok menipis cukup disembunyikan (threshold tetap null).
  const loadLowStock = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: LowStockVariant[] }>('/admin/products/low-stock?per_page=100');
      const items = res.data.data || [];
      setLowStockItems(items);
      setLowStockTotal(res.meta.pagination?.total ?? items.length);
      setLowStockThreshold(
        typeof res.meta.low_stock_threshold === 'number' ? res.meta.low_stock_threshold : null,
      );
    } catch {
      setLowStockThreshold(null);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && user && (user.role === 'admin' || user.role === 'owner')) {
      loadLowStock();
    }
  }, [user, isLoading, loadLowStock]);

  // Debounce pencarian: ketikan baru berlaku setelah berhenti ~300ms,
  // dan selalu kembali ke halaman pertama.
  useEffect(() => {
    const timer = setTimeout(() => {
      setProductSearch(productSearchInput.trim());
      setProductPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [productSearchInput]);

  // Debounce yang sama untuk pencarian pesanan.
  useEffect(() => {
    const timer = setTimeout(() => {
      setOrderSearch(orderSearchInput.trim());
      setOrderPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [orderSearchInput]);

  // Export CSV pesanan mengikuti filter aktif (status, pencarian, tanggal).
  const handleExportOrders = async () => {
    if (exportingOrders) return;
    setError(null);
    setFeedback(null);
    setExportingOrders(true);
    try {
      const filename = await downloadOrdersCsv({
        status: statusFilter || undefined,
        search: orderSearch || undefined,
        date_from: orderDateFrom || undefined,
        date_to: orderDateTo || undefined,
      });
      setFeedback(`CSV pesanan berhasil diunduh (${filename}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengunduh CSV pesanan.');
    } finally {
      setExportingOrders(false);
    }
  };

  const handleUpdateOrderStatus = (orderId: number, status: string) =>
    withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback(`Status pesanan #${orderId} diperbarui menjadi ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status.');
    }
    });

  // Pesanan yang menunggu konfirmasi refund lewat modal.
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);

  const confirmRefundOrder = () => {
    const target = refundTarget;
    if (!target) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/orders/${target.id}/refund`, { method: 'POST' });
      setFeedback(
        `Refund pesanan ${target.order_number} sebesar ${formatRupiah(target.total_amount)} mulai diproses.`,
      );
      setRefundTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memproses refund.');
    }
    });
  };

  // Pesanan Transfer Manual yang menunggu keputusan verifikasi bukti.
  const [manualConfirmTarget, setManualConfirmTarget] = useState<Order | null>(null);
  const [manualRejectTarget, setManualRejectTarget] = useState<Order | null>(null);
  const [manualRejectReason, setManualRejectReason] = useState('');

  const confirmManualPayment = () => {
    const target = manualConfirmTarget;
    if (!target) return;
    return withBusy(async () => {
      setError(null);
      setFeedback(null);
      try {
        await apiFetch(`/admin/orders/${target.id}/confirm-manual-payment`, { method: 'POST' });
        setFeedback(`Pembayaran Transfer Manual pesanan ${target.order_number} terkonfirmasi lunas.`);
        setManualConfirmTarget(null);
        await loadAll();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal mengonfirmasi pembayaran manual.');
      }
    });
  };

  const confirmRejectManualProof = () => {
    const target = manualRejectTarget;
    if (!target) return;
    return withBusy(async () => {
      setError(null);
      setFeedback(null);
      try {
        await apiFetch(`/admin/orders/${target.id}/reject-manual-proof`, {
          method: 'POST',
          body: JSON.stringify({ reason: manualRejectReason.trim() || undefined }),
        });
        setFeedback(`Bukti transfer pesanan ${target.order_number} ditolak. Pembeli diminta unggah ulang.`);
        setManualRejectTarget(null);
        setManualRejectReason('');
        await loadAll();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Gagal menolak bukti transfer.');
      }
    });
  };

  const handleShipOrder = (orderId: number) =>
    withBusy(async () => {
    const tracking = resiInputs[orderId]?.trim();
    if (!tracking) {
      setError('Masukkan nomor resi terlebih dahulu.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/orders/${orderId}/ship`, {
        method: 'POST',
        body: JSON.stringify({ tracking_number: tracking }),
      });
      setFeedback(`Resi pesanan #${orderId} disimpan.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan resi.');
    }
    });

  const toggleLabelSelection = (orderId: number) => {
    setSelectedLabelIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    );
  };

  const openShippingLabel = (orderId: number) => {
    window.open(`/admin/orders/${orderId}/label`, '_blank', 'noopener');
  };

  const openBatchShippingLabels = () => {
    if (selectedLabelIds.length === 0) return;
    window.open(`/admin/labels?ids=${selectedLabelIds.join(',')}`, '_blank', 'noopener');
  };

  const handleSubmitProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateProductForm(productForm, editingProductId !== null);
    if (validationError) {
      setError(validationError);
      return undefined;
    }
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      const payload = buildProductPayload(productForm, editingProductId !== null);

      if (editingProductId) {
        await apiFetch(`/admin/products/${editingProductId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Produk diperbarui.');
      } else {
        await apiFetch('/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback('Produk baru berhasil dibuat.');
      }
      setProductForm(emptyProductForm());
      setEditingProductId(null);
      await Promise.all([loadProducts(productPage, productPerPage, productSearch), loadProductOptions(), loadLowStock()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
    }
    });
  };

  const startEditProduct = (p: Product) => {
    setError(null);
    setFeedback(null);
    setEditingProductId(p.id);
    setProductForm({
      name: p.name,
      description: p.description ?? '',
      category_id: p.category_id ?? p.category?.id ?? null,
      images:
        p.images && p.images.length > 0
          ? p.images.map((img) => img.url)
          : p.thumbnail_url
            ? [p.thumbnail_url]
            : [],
      is_active: p.is_active,
      variants: p.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        name: v.name,
        price: v.price,
        weight_gram: v.weight_gram,
        stock_regular: v.stock_regular,
        is_active: v.is_active,
      })),
    });
  };

  const cancelEditProduct = () => {
    setEditingProductId(null);
    setProductForm(emptyProductForm());
    setImageUrlInput('');
  };

  const updateVariant = (idx: number, patch: Partial<VariantForm>) =>
    setProductForm((prev) => ({
      ...prev,
      variants: prev.variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    }));

  const handleDeleteProduct = (p: Product) => {
    setProductToDelete(p);
  };

  const confirmDeleteProduct = () => {
    const p = productToDelete;
    if (!p) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/products/${p.id}`, { method: 'DELETE' });
      if (editingProductId === p.id) cancelEditProduct();
      setFeedback(`Produk "${p.name}" dinonaktifkan.`);
      setProductToDelete(null);
      await Promise.all([loadProducts(productPage, productPerPage, productSearch), loadProductOptions(), loadLowStock()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menonaktifkan produk.');
    }
    });
  };

  const startEditCategory = (c: Category) => {
    setError(null);
    setFeedback(null);
    setEditingCategoryId(c.id);
    setCategoryForm({ name: c.name, slug: c.slug });
    // Slug yang sudah ada ditampilkan apa adanya; backend hanya
    // mengubah slug bila dikirim eksplisit.
    setCategorySlugTouched(true);
  };

  const cancelEditCategory = () => {
    setEditingCategoryId(null);
    setCategoryForm(emptyCategoryForm());
    setCategorySlugTouched(false);
  };

  const handleSubmitCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const name = categoryForm.name.trim();
    if (!name) {
      setError('Nama kategori wajib diisi.');
      return undefined;
    }
    const slug = categoryForm.slug.trim();
    if (categorySlugTouched && slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setError('Slug hanya boleh huruf kecil, angka, dan tanda hubung (mis. sepatu-lari).');
      return undefined;
    }
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      // Slug kosong = biarkan backend membuat dari nama (buat baru)
      // atau mempertahankan slug lama (edit).
      const payload: { name: string; slug?: string } = { name };
      if (categorySlugTouched && slug) payload.slug = slug;
      if (editingCategoryId) {
        await apiFetch(`/admin/categories/${editingCategoryId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback(`Kategori "${name}" diperbarui.`);
      } else {
        await apiFetch('/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback(`Kategori "${name}" dibuat.`);
      }
      cancelEditCategory();
      // Segarkan daftar kategori (dropdown produk ikut segar) dan
      // daftar produk (nama kategori di baris produk bisa berubah).
      await Promise.all([loadCategories(), loadProducts(productPage, productPerPage, productSearch)]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan kategori.');
    }
    });
  };

  const handleDeleteCategory = (c: Category) => {
    setCategoryToDelete(c);
  };

  const confirmDeleteCategory = () => {
    const c = categoryToDelete;
    if (!c) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/categories/${c.id}`, { method: 'DELETE' });
      if (editingCategoryId === c.id) cancelEditCategory();
      setFeedback(`Kategori "${c.name}" dihapus.`);
      setCategoryToDelete(null);
      await loadCategories();
    } catch (err) {
      // Kategori yang masih dipakai produk aktif ditolak backend
      // (422) — pesannya ditampilkan apa adanya sebagai toast error.
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus kategori.');
    }
    });
  };

  const couponStatus = getCouponStatus;
  const couponValueLabel = formatCouponValue;

  const startEditCoupon = (c: Coupon) => {
    setError(null);
    setFeedback(null);
    setEditingCouponId(c.id);
    setCouponForm({
      code: c.code,
      type: c.type,
      value: String(c.value),
      min_purchase: String(c.min_purchase),
      max_discount: c.max_discount === null ? '' : String(c.max_discount),
      quota: c.quota === null ? '' : String(c.quota),
      per_user_limit: c.per_user_limit === null ? '' : String(c.per_user_limit),
      starts_at: c.starts_at ? toLocalInput(c.starts_at) : '',
      expires_at: c.expires_at ? toLocalInput(c.expires_at) : '',
      is_active: c.is_active,
      applies_to: c.applies_to,
    });
  };

  const cancelEditCoupon = () => {
    setEditingCouponId(null);
    setCouponForm(emptyCouponForm());
  };

  const handleSubmitCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponForm.code.trim().toUpperCase();
    if (!code) {
      setError('Kode kupon wajib diisi.');
      return undefined;
    }
    const value = Number(couponForm.value);
    if (!Number.isInteger(value) || value <= 0) {
      setError('Nilai kupon harus bilangan bulat lebih besar dari 0.');
      return undefined;
    }
    if (couponForm.type === 'percent' && value > 100) {
      setError('Nilai kupon persen maksimal 100.');
      return undefined;
    }
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      const payload = buildCouponPayload(couponForm);
      if (editingCouponId) {
        await apiFetch(`/admin/coupons/${editingCouponId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback(`Kupon "${code}" diperbarui.`);
      } else {
        await apiFetch('/admin/coupons', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback(`Kupon "${code}" dibuat.`);
      }
      cancelEditCoupon();
      await loadCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan kupon.');
    }
    });
  };

  const handleToggleCouponActive = (c: Coupon) =>
    withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/coupons/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !c.is_active }),
      });
      setFeedback(`Kupon "${c.code}" ${c.is_active ? 'dinonaktifkan' : 'diaktifkan'}.`);
      await loadCoupons();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status kupon.');
    }
    });

  const confirmDeleteCoupon = () => {
    const c = couponToDelete;
    if (!c) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/coupons/${c.id}`, { method: 'DELETE' });
      if (editingCouponId === c.id) cancelEditCoupon();
      setFeedback(`Kupon "${c.code}" dihapus.`);
      setCouponToDelete(null);
      await loadCoupons();
    } catch (err) {
      // Kupon yang sudah dipakai ditolak backend (422) — pesannya
      // ditampilkan apa adanya; sarannya adalah menonaktifkan kupon.
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus kupon.');
    }
    });
  };

  const handleSubmitWar = (e: React.FormEvent) => {
    e.preventDefault();
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      const payload = {
        title: warForm.title,
        description: warForm.description,
        start_at: new Date(warForm.start_at).toISOString(),
        end_at: new Date(warForm.end_at).toISOString(),
        allow_cod: warForm.allow_cod,
        checkout_mode: warForm.checkout_mode,
        payment_timeout_minutes: Number(warForm.payment_timeout_minutes),
        status: warForm.status,
        items: warForm.items.map((it) => ({
          ...(it.id ? { id: it.id } : {}),
          product_variant_id: Number(it.product_variant_id),
          war_price: Number(it.war_price),
          allocated_stock: Number(it.allocated_stock),
          max_qty_per_user: Number(it.max_qty_per_user),
        })),
      };

      if (editingWarId) {
        await apiFetch(`/admin/war-events/${editingWarId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Event rilis diperbarui & stok Redis disinkronkan.');
      } else {
        await apiFetch('/admin/war-events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback('Event rilis dibuat & stok Redis disinkronkan.');
      }
      setWarForm(emptyWarForm());
      setEditingWarId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan event rilis.');
    }
    });
  };

  const startEditWar = (ev: WarEvent) => {
    setError(null);
    setFeedback(null);
    setEditingWarId(ev.id);
    setWarForm({
      title: ev.title,
      description: ev.description ?? '',
      start_at: toLocalInput(ev.start_at),
      end_at: toLocalInput(ev.end_at),
      allow_cod: ev.allow_cod,
      checkout_mode: ev.checkout_mode ?? 'direct',
      payment_timeout_minutes: ev.payment_timeout_minutes,
      status: ev.status,
      items: ev.items.map((it) => ({
        id: it.id,
        product_variant_id: it.product_variant.id,
        war_price: it.war_price,
        allocated_stock: it.allocated_stock,
        max_qty_per_user: it.max_qty_per_user,
      })),
    });
  };

  const cancelEditWar = () => {
    setEditingWarId(null);
    setWarForm(emptyWarForm());
  };

  const handleDeleteWar = (ev: WarEvent) => {
    setWarToDelete(ev);
  };

  const confirmDeleteWar = () => {
    const ev = warToDelete;
    if (!ev) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/war-events/${ev.id}`, { method: 'DELETE' });
      if (editingWarId === ev.id) cancelEditWar();
      setFeedback(`Event rilis "${ev.title}" dihapus.`);
      setWarToDelete(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus event rilis.');
    }
    });
  };

  const handleSyncRedis = (eventId: number) =>
    withBusy(async () => {
    setError(null);
    try {
      await apiFetch(`/admin/war-events/${eventId}/sync-redis`, { method: 'POST' });
      setFeedback(`Stok Redis event #${eventId} disinkronkan.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal sinkronisasi Redis.');
    }
    });

  // --- Antrean persetujuan admin (mode rilis approval) ---
  const loadApprovals = useCallback(
    async (eventId: number, page: number, perPage: number) => {
      const res = await apiFetch<{ data: Order[] }>(
        `/admin/war-events/${eventId}/approvals?page=${page}&per_page=${perPage}`,
      );
      setApprovalQueue(res.data.data || []);
      setApprovalMeta(res.meta.pagination ?? null);
      setApprovalEventItems(res.meta.event_items ?? []);
    },
    [],
  );

  const toggleApprovalPanel = (eventId: number) => {
    if (approvalEventId === eventId) {
      setApprovalEventId(null);
      return;
    }
    setApprovalEventId(eventId);
    setApprovalPage(1);
    loadApprovals(eventId, 1, approvalPerPage).catch((err) => {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat antrean persetujuan.');
    });
  };

  const handleApproveOrder = (order: Order) =>
    withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/orders/${order.id}/approve`, { method: 'POST' });
      setFeedback(
        `Pesanan ${order.order_number} disetujui. Instruksi pembayaran dibuat dan batas bayar mulai berjalan.`,
      );
      if (approvalEventId !== null) await loadApprovals(approvalEventId, approvalPage, approvalPerPage);
      await loadAll();
    } catch (err) {
      // Mis. stok sudah dipegang pemenang lain (422 OUT_OF_STOCK).
      setError(err instanceof ApiError ? err.message : 'Gagal menyetujui pesanan.');
    }
    });

  const confirmRejectOrder = () => {
    const target = rejectTarget;
    if (!target) return;
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/admin/orders/${target.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() || null }),
      });
      setFeedback(`Pesanan ${target.order_number} ditolak dari antrean persetujuan.`);
      setRejectTarget(null);
      setRejectReason('');
      if (approvalEventId !== null) await loadApprovals(approvalEventId, approvalPage, approvalPerPage);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menolak pesanan.');
    }
    });
  };

  const handleToggleCodBlock = (customer: User) =>
    withBusy(async () => {
    setError(null);
    try {
      await apiFetch(`/admin/users/${customer.id}/cod-block`, {
        method: 'PATCH',
        body: JSON.stringify({
          is_cod_blocked: !customer.is_cod_blocked,
          reason: !customer.is_cod_blocked ? 'Diblokir Admin karena indikasi COD fiktif' : null,
        }),
      });
      setFeedback(`Status COD untuk ${customer.name} diperbarui.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengubah status COD.');
    }
    });

  if (isLoading || !user) return <DashboardSkeleton />;

  const allVariants = productOptions.flatMap((p) =>
    p.variants.map((v) => ({ id: v.id, label: `${p.name} — ${v.name} (${v.sku})` })),
  );

  return (
    <div className="animate-fade-up space-y-8">
      <PageHeader
        eyebrow="Operasional"
        title="Panel Admin"
        description="Kelola pesanan, katalog produk, jadwal rilis terbatas, dan akses COD pelanggan."
      >
        <Tabs
          ariaLabel="Bagian panel admin"
          active={tab}
          onChange={setTab}
          items={[
            { id: 'orders', label: 'Pesanan', count: orderMeta?.total ?? orders.length },
            { id: 'products', label: 'Produk', count: productTotalAll ?? products.length },
            { id: 'categories', label: 'Kategori', count: categories.length },
            { id: 'war', label: 'Rilis', count: warMeta?.total ?? warEvents.length },
            { id: 'users', label: 'Customer & COD', count: customerMeta?.total ?? customers.length },
            { id: 'coupons', label: 'Kupon', count: couponMeta?.total ?? coupons.length },
            { id: 'reviews', label: 'Ulasan' },
          ]}
        />
      </PageHeader>

      <Toast
        feedback={feedback}
        error={error}
        onCloseFeedback={() => setFeedback(null)}
        onCloseError={() => setError(null)}
      />

      {tab === 'orders' && (
        <Card>
          <CardHeader
            eyebrow="Fulfillment"
            title="Pesanan Masuk"
            description="Proses packing, input resi, dan pantau status pembayaran."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={openBatchShippingLabels}
                  disabled={busy || selectedLabelIds.length === 0}
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={2} />
                  Cetak Label Terpilih ({selectedLabelIds.length})
                </Button>
                <Input
                  aria-label="Cari pesanan"
                  placeholder="Cari nomor order / pembeli..."
                  value={orderSearchInput}
                  onChange={(e) => setOrderSearchInput(e.target.value)}
                  className="w-56 py-2 text-xs"
                />
                <Input
                  aria-label="Tanggal awal pesanan"
                  type="date"
                  value={orderDateFrom}
                  onChange={(e) => {
                    setOrderDateFrom(e.target.value);
                    setOrderPage(1);
                  }}
                  className="w-40 py-2 text-xs"
                />
                <Input
                  aria-label="Tanggal akhir pesanan"
                  type="date"
                  value={orderDateTo}
                  onChange={(e) => {
                    setOrderDateTo(e.target.value);
                    setOrderPage(1);
                  }}
                  className="w-40 py-2 text-xs"
                />
                <Select
                  aria-label="Filter status pesanan"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setOrderPage(1);
                  }}
                  className="w-48 py-2 text-xs"
                >
                <option value="">Semua Status</option>
                <option value="pending_approval">Menunggu Persetujuan</option>
                <option value="pending_payment">Pending Payment</option>
                <option value="paid">Paid</option>
                <option value="processing">Processing</option>
                <option value="shipped">Shipped</option>
                <option value="completed">Completed</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
                <option value="rejected">Ditolak Admin</option>
                </Select>
                <Button size="sm" variant="secondary" onClick={handleExportOrders} disabled={exportingOrders}>
                  <Download className="h-3.5 w-3.5" strokeWidth={2} />
                  {exportingOrders ? 'Mengunduh...' : 'Export CSV'}
                </Button>
              </div>
            }
          />
          <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
            {orders.length === 0 && (
              <EmptyState
                icon={ShoppingBag}
                title="Tidak ada pesanan"
                description="Belum ada pesanan pada filter ini. Pesanan baru akan muncul di sini secara otomatis."
              />
            )}
            {orders.map((order) => (
              <div key={order.id} className="space-y-3.5 px-5 py-5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Pilih pesanan ${order.order_number} untuk cetak label`}
                        title={
                          canPrintShippingLabel(order.status)
                            ? 'Pilih untuk cetak label batch'
                            : 'Label hanya untuk pesanan lunas/diproses/dikirim/selesai'
                        }
                        checked={selectedLabelIds.includes(order.id)}
                        disabled={!canPrintShippingLabel(order.status)}
                        onChange={() => toggleLabelSelection(order.id)}
                        className="h-4 w-4 shrink-0 accent-neutral-950 disabled:cursor-not-allowed disabled:opacity-30"
                      />
                      <span className="font-mono text-sm font-semibold tracking-tight text-neutral-950">
                        {order.order_number}
                      </span>
                      {order.war_event && (
                        <Badge tone="brass">
                          <Zap className="h-3 w-3" strokeWidth={2} />
                          {order.war_event.title}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-neutral-500">
                      {order.user?.name} • {order.payment_method.toUpperCase()} • {order.items.length} item •{' '}
                      {formatDateTimeID(order.created_at)}
                    </p>
                    {order.tracking_number && (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-neutral-500">
                        <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Resi: <span className="font-mono font-medium text-neutral-800">{order.tracking_number}</span>
                      </p>
                    )}
                    {order.refund_status && order.refund_status !== 'none' && (
                      <p className="mt-1 text-xs text-neutral-500">
                        Refund{' '}
                        <span className="font-medium tabular-nums text-neutral-800">
                          {formatRupiah(order.refund_amount ?? order.total_amount)}
                        </span>{' '}
                        • {refundMethodLabel(order.refund_method)}
                        {getRefundAccount(order) && <> • {formatRefundAccount(getRefundAccount(order))}</>}
                        {order.refund_status === 'completed' && order.refunded_at && (
                          <> • {formatDateTimeID(order.refunded_at)}</>
                        )}
                        {order.refund_status === 'failed' && order.refund_failure_reason && (
                          <>
                            {' '}• <span className="font-medium text-red-700">Gagal: {order.refund_failure_reason}</span>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-display text-base font-semibold tabular-nums text-neutral-950">
                      {formatRupiah(order.total_amount)}
                    </span>
                    <StatusBadge status={order.status} />
                    <RefundBadge status={order.refund_status} />
                    {order.payment_method === 'manual_transfer' && order.status === 'pending_payment' && (
                      <Badge tone={getManualProofMeta(order.manual_proof_status).tone}>
                        <Landmark className="h-3 w-3" strokeWidth={2} />
                        {needsManualVerification(order)
                          ? 'Menunggu Verifikasi Transfer'
                          : getManualProofMeta(order.manual_proof_status).label}
                      </Badge>
                    )}
                  </div>
                </div>

                {order.payment_method === 'manual_transfer' && order.status === 'pending_payment' && (
                  <div className="flex flex-wrap items-start gap-4 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4">
                    {order.manual_proof_url ? (
                      <a
                        href={order.manual_proof_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Klik untuk memperbesar bukti transfer"
                        className="relative block h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-neutral-200 bg-white"
                      >
                        <Image src={order.manual_proof_url} alt={`Bukti transfer ${order.order_number}`} fill sizes="112px" className="object-cover" unoptimized />
                      </a>
                    ) : (
                      <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-white px-2 text-center text-[11px] text-neutral-400">
                        Belum ada bukti
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-semibold text-neutral-900">
                        Transfer Manual • {getManualProofMeta(order.manual_proof_status).label}
                      </p>
                      {order.manual_proof_uploaded_at && (
                        <p className="text-xs text-neutral-500">
                          Bukti diunggah {formatDateTimeID(order.manual_proof_uploaded_at)}
                        </p>
                      )}
                      {order.manual_proof_status === 'rejected' && (
                        <p className="text-xs text-red-700">
                          Bukti ditolak{order.manual_proof_rejection_reason ? `: ${order.manual_proof_rejection_reason}` : ''}.
                          Menunggu pembeli mengunggah ulang.
                        </p>
                      )}
                      {order.manual_proof_status === 'none' || !order.manual_proof_status ? (
                        <p className="text-xs text-neutral-500">Pembeli belum mengunggah bukti transfer.</p>
                      ) : null}
                      {needsManualVerification(order) && (
                        <div className="flex flex-wrap gap-2 pt-1.5">
                          <Button size="sm" onClick={() => setManualConfirmTarget(order)} disabled={busy}>
                            <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                            Konfirmasi Lunas
                          </Button>
                          <Button
                            size="sm"
                            variant="dangerSoft"
                            onClick={() => {
                              setManualRejectTarget(order);
                              setManualRejectReason('');
                            }}
                            disabled={busy}
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} />
                            Tolak Bukti
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {order.status === 'paid' && (
                    <Button size="sm" onClick={() => handleUpdateOrderStatus(order.id, 'processing')} disabled={busy}>
                      <Package className="h-3.5 w-3.5" strokeWidth={2} />
                      Proses Packing
                    </Button>
                  )}

                  {canPrintShippingLabel(order.status) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openShippingLabel(order.id)}
                      disabled={busy}
                    >
                      <Printer className="h-3.5 w-3.5" strokeWidth={2} />
                      Cetak Label
                    </Button>
                  )}

                  {(order.status === 'paid' || order.status === 'processing') && (
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                      <Input
                        placeholder="Masukkan Nomor Resi"
                        aria-label={`Nomor resi pesanan ${order.order_number}`}
                        value={resiInputs[order.id] ?? ''}
                        onChange={(e) => setResiInputs({ ...resiInputs, [order.id]: e.target.value })}
                        className="min-w-0 flex-1 py-2 text-xs sm:w-52 sm:flex-initial"
                      />
                      <Button size="sm" onClick={() => handleShipOrder(order.id)} disabled={busy}>
                        <Truck className="h-3.5 w-3.5" strokeWidth={2} />
                        Kirim & Simpan Resi
                      </Button>
                    </div>
                  )}

                  {order.status === 'pending_approval' && (
                    <>
                      <Button size="sm" onClick={() => handleApproveOrder(order)} disabled={busy}>
                        <UserCheck className="h-3.5 w-3.5" strokeWidth={2} />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="dangerSoft"
                        onClick={() => {
                          setRejectTarget(order);
                          setRejectReason('');
                        }}
                        disabled={busy}
                      >
                        <UserX className="h-3.5 w-3.5" strokeWidth={2} />
                        Tolak
                      </Button>
                    </>
                  )}

                  {order.status === 'shipped' && (
                    <Button size="sm" onClick={() => handleUpdateOrderStatus(order.id, 'completed')} disabled={busy}>
                      <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                      Tandai Selesai
                    </Button>
                  )}

                  {(order.status === 'pending_payment' || order.status === 'paid' || order.status === 'processing') && (
                    <Button
                      size="sm"
                      variant="dangerSoft"
                      onClick={() => handleUpdateOrderStatus(order.id, 'cancelled')}
                      disabled={busy}
                    >
                      <Ban className="h-3.5 w-3.5" strokeWidth={2} />
                      Batalkan & Pulihkan Stok
                    </Button>
                  )}

                  {canRefund(order) && order.refund_status !== 'failed' && (
                    <Button
                      size="sm"
                      variant="dangerSoft"
                      onClick={() => setRefundTarget(order)}
                      disabled={busy}
                    >
                      <Undo2 className="h-3.5 w-3.5" strokeWidth={2} />
                      {order.refund_status === 'pending' ? 'Proses Refund' : 'Refund'}
                    </Button>
                  )}

                  {canRefund(order) && order.refund_status === 'failed' && (
                    <Button
                      size="sm"
                      variant="dangerSoft"
                      onClick={() => setRefundTarget(order)}
                      disabled={busy}
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                      Coba Refund Lagi
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Pagination
            meta={orderMeta}
            onPageChange={setOrderPage}
            onPerPageChange={(n) => {
              setOrderPerPage(n);
              setOrderPage(1);
            }}
            itemLabel="pesanan"
            disabled={busy}
          />
        </Card>
      )}

      {tab === 'products' && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card className="lg:sticky lg:top-24">
            <CardHeader
              eyebrow="Katalog"
              title={editingProductId ? 'Edit Produk' : 'Tambah Produk Baru'}
              description="Atur detail produk beserta seluruh variannya."
              actions={
                editingProductId ? (
                  <Button size="sm" variant="secondary" onClick={cancelEditProduct}>
                    <X className="h-3.5 w-3.5" strokeWidth={2} /> Batal Edit
                  </Button>
                ) : undefined
              }
            />
            <form onSubmit={handleSubmitProduct} className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Nama Produk *">
                <Input
                  required
                  placeholder="Mis. Hoodie Oversize Washed Black"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                />
              </Field>
              <Field label="Deskripsi *">
                <Textarea
                  required
                  placeholder="Bahan, potongan, dan detail produk..."
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  rows={3}
                />
              </Field>
              <Field label="Kategori *">
                <Select
                  required
                  aria-label="Kategori produk"
                  value={productForm.category_id ?? ''}
                  onChange={(e) =>
                    setProductForm({ ...productForm, category_id: e.target.value ? Number(e.target.value) : null })
                  }
                >
                  <option value="">Pilih Kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Gambar Produk *" hint="JPG/PNG/WebP, maks 2 MB per gambar. Gambar pertama menjadi gambar utama.">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  aria-label="Pilih gambar produk"
                  onChange={(e) => void handleImageFiles(e.target.files)}
                />
                <div className="space-y-3">
                  <Button
                    variant="secondary"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={uploadingImage || busy}
                  >
                    <ImagePlus className="h-3.5 w-3.5" strokeWidth={2} />
                    {uploadingImage ? 'Mengunggah...' : 'Upload Gambar'}
                  </Button>

                  {productForm.images.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {productForm.images.map((url, idx) => (
                        <div key={`${url}-${idx}`} className="group relative aspect-square overflow-hidden rounded-xl border border-neutral-200 bg-stone-50">
                          <Image src={url} alt={`Gambar produk ${idx + 1}`} fill sizes="120px" className="object-cover" />
                          {idx === 0 && (
                            <span className="absolute left-1.5 top-1.5 rounded-full bg-neutral-950/85 px-2 py-0.5 text-[10px] font-semibold text-white">
                              Utama
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={`Hapus gambar ${idx + 1}`}
                            onClick={() => removeImage(idx)}
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950/85 text-white transition-opacity hover:bg-neutral-950"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Input
                      type="url"
                      placeholder="atau tempel URL gambar https://..."
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      className="flex-1"
                    />
                    <Button variant="secondary" onClick={handleAddImageUrl} disabled={!imageUrlInput.trim()}>
                      Tambah URL
                    </Button>
                  </div>
                </div>
              </Field>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">Varian Produk</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setProductForm({ ...productForm, variants: [...productForm.variants, emptyVariant()] })}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} /> Tambah Varian
                  </Button>
                </div>
                {productForm.variants.map((v, idx) => (
                  <div key={v.id ?? `new-${idx}`} className="space-y-3 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-700">
                        Varian {idx + 1}
                        {v.id && <span className="ml-1.5 font-normal text-neutral-400">(tersimpan)</span>}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-neutral-600">
                          <input
                            type="checkbox"
                            checked={v.is_active}
                            onChange={(e) => updateVariant(idx, { is_active: e.target.checked })}
                            className="h-3.5 w-3.5 rounded border-neutral-300 accent-neutral-950"
                          />
                          Aktif
                        </label>
                        {!v.id && productForm.variants.length > 1 && (
                          <Button
                            size="sm"
                            variant="dangerSoft"
                            aria-label={`Hapus varian ${idx + 1}`}
                            onClick={() =>
                              setProductForm({ ...productForm, variants: productForm.variants.filter((_, i) => i !== idx) })
                            }
                            className="px-2.5"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <Field label="SKU Unik *">
                        <Input
                          required
                          placeholder="SKU-001"
                          value={v.sku}
                          onChange={(e) => updateVariant(idx, { sku: e.target.value })}
                          className="px-2.5 py-2 font-mono text-xs"
                        />
                      </Field>
                      <Field label="Nama Varian *">
                        <Input
                          required
                          placeholder="Default"
                          value={v.name}
                          onChange={(e) => updateVariant(idx, { name: e.target.value })}
                          className="px-2.5 py-2 text-xs"
                        />
                      </Field>
                      <Field label="Harga (Rp) *">
                        <Input
                          type="number"
                          min={1000}
                          required
                          value={v.price}
                          onChange={(e) => updateVariant(idx, { price: Number(e.target.value) })}
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                      <Field label="Berat (gram) *">
                        <Input
                          type="number"
                          min={1}
                          required
                          value={v.weight_gram}
                          onChange={(e) => updateVariant(idx, { weight_gram: Number(e.target.value) })}
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                      <Field label="Stok Reguler *">
                        <Input
                          type="number"
                          min={0}
                          required
                          value={v.stock_regular}
                          onChange={(e) => updateVariant(idx, { stock_regular: Number(e.target.value) })}
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                    </div>
                  </div>
                ))}
                {editingProductId && (
                  <p className="text-[11px] leading-relaxed text-neutral-400">
                    Varian yang sudah tersimpan tidak bisa dihapus dari sini — nonaktifkan lewat centang "Aktif" agar
                    tidak tampil di katalog.
                  </p>
                )}
              </div>

              <Switch
                checked={productForm.is_active}
                onChange={(checked) => setProductForm({ ...productForm, is_active: checked })}
                label="Produk aktif"
                description="Produk nonaktif tidak tampil di katalog pembeli."
              />
              <Button type="submit" disabled={busy} className="w-full">
                {editingProductId ? (
                  <Pencil className="h-4 w-4" strokeWidth={2} />
                ) : (
                  <Plus className="h-4 w-4" strokeWidth={2} />
                )}
                {busy ? 'Menyimpan...' : editingProductId ? 'Simpan Perubahan' : 'Simpan Produk'}
              </Button>
            </form>
          </Card>

          <div className="space-y-6 lg:col-span-2">
            {lowStockThreshold !== null && (
              <Card>
                <CardHeader
                  eyebrow="Inventaris"
                  title="Stok Menipis"
                  description={`Varian aktif dengan stok reguler ${lowStockThreshold} atau kurang. Klik Restock untuk mengubah stok lewat form edit produk.`}
                  actions={
                    lowStockTotal > 0 ? (
                      <Badge tone="warning">{lowStockTotal} varian</Badge>
                    ) : undefined
                  }
                />
                <div className="mt-5 border-t border-neutral-100">
                  {lowStockItems.length === 0 ? (
                    <EmptyState
                      icon={Package}
                      title="Tidak ada stok menipis"
                      description={`Semua varian aktif berada di atas ambang ${lowStockThreshold}.`}
                      className="py-8"
                    />
                  ) : (
                    <div className="divide-y divide-neutral-100">
                      {lowStockItems.map((item) => {
                        const target = item.product
                          ? productOptions.find((p) => p.id === item.product?.id)
                          : undefined;
                        return (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6"
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-neutral-600">
                              <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={2} aria-hidden="true" />
                              <span className="font-medium text-neutral-950">{item.product?.name ?? 'Produk'}</span>
                              <span className="text-neutral-300">—</span>
                              {item.name}
                              <span className="font-mono text-xs text-neutral-400">{item.sku}</span>
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-sm font-semibold tabular-nums text-amber-700">
                                Stok {item.stock_regular}
                              </span>
                              {target && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => {
                                    startEditProduct(target);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Restock
                                </Button>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {lowStockTotal > lowStockItems.length && (
                    <p className="border-t border-neutral-100 px-5 py-3 text-xs text-neutral-500 sm:px-6">
                      Menampilkan {lowStockItems.length} dari {lowStockTotal} varian menipis.
                    </p>
                  )}
                </div>
              </Card>
            )}

            <Card>
              <CardHeader
                eyebrow="Inventaris"
                title="Daftar Produk"
                description={`${productTotalAll ?? productMeta?.total ?? products.length} produk terdaftar di katalog.`}
              />
            <div className="px-5 pt-5 sm:px-6">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
                  strokeWidth={2}
                />
                <Input
                  value={productSearchInput}
                  onChange={(e) => setProductSearchInput(e.target.value)}
                  placeholder="Cari nama produk, SKU, atau kategori…"
                  className="pl-10 pr-10"
                  aria-label="Cari produk"
                />
                {productSearchInput && (
                  <button
                    type="button"
                    onClick={() => setProductSearchInput('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 transition-colors hover:text-neutral-950"
                    aria-label="Bersihkan pencarian"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
              </div>
            </div>
            <div
              className={cn(
                'mt-5 border-t border-neutral-100 transition-opacity duration-150',
                productsLoading && 'pointer-events-none opacity-50',
              )}
            >
              <div className="hidden grid-cols-[1fr_auto] gap-4 px-5 py-3 sm:grid sm:px-6" aria-hidden="true">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Produk & Varian</span>
                <span className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Harga • Stok</span>
              </div>
              <div className="divide-y divide-neutral-100">
                {products.length === 0 &&
                  !productsLoading &&
                  (productSearch ? (
                    <EmptyState
                      icon={SearchX}
                      title={`Tidak ada produk yang cocok dengan "${productSearch}"`}
                      description="Coba kata kunci lain, atau bersihkan pencarian untuk melihat semua produk."
                      action={
                        <Button size="sm" variant="secondary" onClick={() => setProductSearchInput('')}>
                          Bersihkan pencarian
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={Package}
                      title="Belum ada produk"
                      description="Tambahkan produk pertama lewat formulir di samping untuk mulai mengisi katalog."
                    />
                  ))}
                {products.map((p) => (
                  <div key={p.id} className="px-5 py-5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-stone-50 text-neutral-300">
                          {p.thumbnail_url ? (
                            <Image src={p.thumbnail_url} alt={p.name} fill sizes="48px" className="object-cover" />
                          ) : (
                            <Package className="h-5 w-5" strokeWidth={1.75} />
                          )}
                        </span>
                        <span className="font-display text-[15px] font-semibold tracking-tight text-neutral-950">{p.name}</span>
                        {p.category && <Badge tone="neutral">{p.category.name}</Badge>}
                        {!p.is_active && <Badge tone="warning">Nonaktif</Badge>}
                        {p.images && p.images.length > 1 && <Badge tone="neutral">{p.images.length} gambar</Badge>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => startEditProduct(p)} disabled={busy}>
                          <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Edit
                        </Button>
                        {p.is_active && (
                          <Button size="sm" variant="dangerSoft" onClick={() => handleDeleteProduct(p)} disabled={busy}>
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Nonaktifkan
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {p.variants.map((v) => (
                        <div
                          key={v.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-100 bg-stone-50/80 px-3.5 py-2.5 text-xs"
                        >
                          <span className="flex flex-wrap items-center gap-1.5 text-neutral-600">
                            <span className="font-mono font-medium text-neutral-800">{v.sku}</span>
                            <span className="text-neutral-300">/</span>
                            {v.name}
                            {!v.is_active && <Badge tone="warning">Varian Nonaktif</Badge>}
                            {p.is_active &&
                              v.is_active &&
                              lowStockThreshold !== null &&
                              v.stock_regular <= lowStockThreshold && (
                                <Badge tone="warning">Stok menipis</Badge>
                              )}
                          </span>
                          <span className="font-semibold tabular-nums text-neutral-950">
                            {formatRupiah(v.price)}
                            <span className="ml-2 font-normal text-neutral-500">
                              Stok {v.stock_regular} • {v.weight_gram} g
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <Pagination
              meta={productMeta}
              onPageChange={setProductPage}
              onPerPageChange={(n) => {
                setProductPerPage(n);
                setProductPage(1);
              }}
              itemLabel="produk"
              disabled={productsLoading || busy}
            />
            </Card>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card className="lg:sticky lg:top-24">
            <CardHeader
              eyebrow="Katalog"
              title={editingCategoryId ? 'Edit Kategori' : 'Tambah Kategori Baru'}
              description="Kategori mengelompokkan produk di katalog dan filter toko."
              actions={
                editingCategoryId ? (
                  <Button size="sm" variant="secondary" onClick={cancelEditCategory}>
                    <X className="h-3.5 w-3.5" strokeWidth={2} /> Batal Edit
                  </Button>
                ) : undefined
              }
            />
            <form onSubmit={handleSubmitCategory} className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Nama Kategori *">
                <Input
                  required
                  placeholder="Mis. Sepatu Lari"
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                />
              </Field>
              <Field
                label="Slug (opsional)"
                hint={
                  categorySlugTouched
                    ? 'Slug dipakai di URL katalog. Huruf kecil, angka, dan tanda hubung.'
                    : `Kosongkan untuk dibuat otomatis dari nama${categoryForm.name.trim() ? `: "${slugifyCategoryName(categoryForm.name)}"` : ''}.`
                }
              >
                <Input
                  placeholder={slugifyCategoryName(categoryForm.name) || 'sepatu-lari'}
                  value={categorySlugTouched ? categoryForm.slug : slugifyCategoryName(categoryForm.name)}
                  onChange={(e) => {
                    setCategorySlugTouched(true);
                    setCategoryForm({ ...categoryForm, slug: e.target.value });
                  }}
                />
              </Field>
              <Button type="submit" className="w-full" disabled={busy}>
                {editingCategoryId ? (
                  <>
                    <CheckCheck className="h-4 w-4" strokeWidth={2} /> Simpan Perubahan
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" strokeWidth={2} /> Tambah Kategori
                  </>
                )}
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader
              eyebrow="Katalog"
              title="Daftar Kategori"
              description="Kategori yang masih dipakai produk aktif tidak bisa dihapus."
            />
            <div className="mt-5 border-t border-neutral-100">
              <div className="hidden grid-cols-[1.4fr_1.2fr_0.6fr_auto] gap-4 px-5 py-3 sm:grid sm:px-6" aria-hidden="true">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Kategori</span>
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Slug</span>
                <span className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Produk Aktif</span>
                <span className="w-44 text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Aksi</span>
              </div>
              <div className="divide-y divide-neutral-100">
                {categories.length === 0 && (
                  <EmptyState
                    icon={Tags}
                    title="Belum ada kategori"
                    description="Buat kategori pertama lewat form di samping agar produk bisa dikelompokkan."
                  />
                )}
                {categories.map((c) => (
                  <div
                    key={c.id}
                    className="grid items-center gap-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:grid-cols-[1.4fr_1.2fr_0.6fr_auto] sm:gap-4 sm:px-6"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300">
                        {c.name.slice(0, 2)}
                      </span>
                      <div className="truncate font-semibold text-neutral-950">{c.name}</div>
                    </div>
                    <div className="truncate font-mono text-xs text-neutral-500">{c.slug}</div>
                    <div className="text-sm font-semibold tabular-nums text-neutral-950 sm:text-right">{c.products_count ?? 0}</div>
                    <div className="flex gap-2 sm:w-44 sm:justify-end">
                      <Button size="sm" variant="secondary" onClick={() => startEditCategory(c)} disabled={busy}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Edit
                      </Button>
                      <Button size="sm" variant="dangerSoft" onClick={() => handleDeleteCategory(c)} disabled={busy}>
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Hapus
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'war' && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card className="lg:sticky lg:top-24">
            <CardHeader
              eyebrow="Rilis Terbatas"
              title={editingWarId ? 'Edit Rilis Terbatas' : 'Jadwalkan Rilis Terbatas'}
              description="Atur jadwal, kuota stok, dan harga khusus rilis."
              actions={
                editingWarId ? (
                  <Button size="sm" variant="secondary" onClick={cancelEditWar}>
                    <X className="h-3.5 w-3.5" strokeWidth={2} /> Batal Edit
                  </Button>
                ) : undefined
              }
            />
            <form onSubmit={handleSubmitWar} className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Judul Rilis">
                <Input
                  required
                  placeholder="Mis. Drop 04 — Midnight Series"
                  value={warForm.title}
                  onChange={(e) => setWarForm({ ...warForm, title: e.target.value })}
                />
              </Field>
              <Field label="Deskripsi (opsional)">
                <Textarea
                  placeholder="Cerita singkat di balik rilis ini..."
                  value={warForm.description}
                  onChange={(e) => setWarForm({ ...warForm, description: e.target.value })}
                  rows={2}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Mulai">
                  <Input
                    type="datetime-local"
                    required
                    value={warForm.start_at}
                    onChange={(e) => setWarForm({ ...warForm, start_at: e.target.value })}
                    className="py-2 text-xs"
                  />
                </Field>
                <Field label="Berakhir">
                  <Input
                    type="datetime-local"
                    required
                    value={warForm.end_at}
                    onChange={(e) => setWarForm({ ...warForm, end_at: e.target.value })}
                    className="py-2 text-xs"
                  />
                </Field>
                <Field label="Status">
                  <Select
                    value={warForm.status}
                    onChange={(e) => setWarForm({ ...warForm, status: e.target.value })}
                    className="py-2 text-xs"
                  >
                    <option value="draft">Draft</option>
                    <option value="scheduled">Terjadwal</option>
                    <option value="active">Aktif</option>
                    <option value="ended">Berakhir</option>
                  </Select>
                </Field>
                <Field label="Batas Bayar (menit)">
                  <Input
                    type="number"
                    min={3}
                    max={120}
                    required
                    value={warForm.payment_timeout_minutes}
                    onChange={(e) => setWarForm({ ...warForm, payment_timeout_minutes: Number(e.target.value) })}
                    className="py-2 text-xs tabular-nums"
                  />
                </Field>
                <Field label="Mode Checkout">
                  <Select
                    value={warForm.checkout_mode}
                    onChange={(e) => setWarForm({ ...warForm, checkout_mode: e.target.value })}
                    className="py-2 text-xs"
                    aria-label="Mode checkout rilis"
                  >
                    <option value="direct">Langsung Bayar</option>
                    <option value="approval">Persetujuan Admin</option>
                  </Select>
                </Field>
              </div>
              <p className="-mt-2 text-[11px] leading-relaxed text-neutral-500">
                {warForm.checkout_mode === 'approval'
                  ? 'Persetujuan Admin: pembeli balapan checkout masuk antrean; stok baru terkunci dan instruksi bayar baru dibuat setelah Anda approve. Batas bayar dihitung sejak approve (default QRIS 10 menit, VA 15 menit bila batas bayar dibiarkan 15).'
                  : 'Langsung Bayar: checkout langsung mengunci stok dan membuat instruksi pembayaran seperti biasa.'}
              </p>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">Item Rilis</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setWarForm({ ...warForm, items: [...warForm.items, { ...emptyWarItem(), product_variant_id: allVariants[0]?.id ?? 0 }] })}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} /> Tambah Item
                  </Button>
                </div>
                {warForm.items.map((it, idx) => (
                  <div key={it.id ?? `new-${idx}`} className="space-y-3 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4">
                    <div className="flex items-center gap-2">
                      <Select
                        aria-label="Varian produk item rilis"
                        value={it.product_variant_id}
                        onChange={(e) =>
                          setWarForm({
                            ...warForm,
                            items: warForm.items.map((x, i) => (i === idx ? { ...x, product_variant_id: Number(e.target.value) } : x)),
                          })
                        }
                        className="py-2 text-xs"
                      >
                        {allVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </Select>
                      {warForm.items.length > 1 && (
                        <Button
                          size="sm"
                          variant="dangerSoft"
                          aria-label="Hapus item"
                          onClick={() => setWarForm({ ...warForm, items: warForm.items.filter((_, i) => i !== idx) })}
                          className="shrink-0 px-2.5"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <Field label="Harga Rilis (Rp)">
                        <Input
                          type="number"
                          required
                          value={it.war_price}
                          onChange={(e) =>
                            setWarForm({
                              ...warForm,
                              items: warForm.items.map((x, i) => (i === idx ? { ...x, war_price: Number(e.target.value) } : x)),
                            })
                          }
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                      <Field label="Kuota Stok">
                        <Input
                          type="number"
                          required
                          value={it.allocated_stock}
                          onChange={(e) =>
                            setWarForm({
                              ...warForm,
                              items: warForm.items.map((x, i) => (i === idx ? { ...x, allocated_stock: Number(e.target.value) } : x)),
                            })
                          }
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                      <Field label="Maks/Akun">
                        <Input
                          type="number"
                          min={1}
                          max={10}
                          required
                          value={it.max_qty_per_user}
                          onChange={(e) =>
                            setWarForm({
                              ...warForm,
                              items: warForm.items.map((x, i) => (i === idx ? { ...x, max_qty_per_user: Number(e.target.value) } : x)),
                            })
                          }
                          className="px-2.5 py-2 text-xs tabular-nums"
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-700 shadow-soft transition-colors hover:border-neutral-300">
                <input
                  type="checkbox"
                  checked={warForm.allow_cod}
                  onChange={(e) => setWarForm({ ...warForm, allow_cod: e.target.checked })}
                  className="h-4 w-4 rounded border-neutral-300 accent-neutral-950"
                />
                Izinkan COD untuk rilis ini
              </label>
              <Button type="submit" disabled={busy} className="w-full">
                <Zap className="h-4 w-4" strokeWidth={2} />
                {busy ? 'Menyimpan...' : editingWarId ? 'Simpan Perubahan & Sync Redis' : 'Simpan & Sync Redis'}
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader
              eyebrow="Jadwal Rilis"
              title="Event Rilis Terbatas"
              description={`${warMeta?.total ?? warEvents.length} event terjadwal di WarDrop.`}
            />
            <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
              {warEvents.length === 0 && (
                <EmptyState
                  icon={CalendarClock}
                  title="Belum ada event rilis"
                  description="Jadwalkan rilis terbatas pertama lewat formulir di samping untuk mulai menjual dengan sistem war."
                />
              )}
              {warEvents.map((ev) => (
                <div key={ev.id} className="space-y-4 px-5 py-5 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-display text-[15px] font-semibold tracking-tight text-neutral-950">{ev.title}</span>
                        <Badge tone={WAR_STATUS_TONE[ev.status]}>{WAR_STATUS_LABEL[ev.status]}</Badge>
                        {ev.checkout_mode === 'approval' && <Badge tone="brass">Persetujuan Admin</Badge>}
                        {ev.is_live_now && (
                          <Badge tone="danger">
                            <span className="relative flex h-1.5 w-1.5">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-70" />
                              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-600" />
                            </span>
                            Live
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs text-neutral-500">
                        {formatDateTimeID(ev.start_at)} — {formatDateTimeID(ev.end_at)} • COD: {ev.allow_cod ? 'Ya' : 'Tidak'} •
                        Batas bayar {ev.payment_timeout_minutes} menit
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ev.checkout_mode === 'approval' && (
                        <Button size="sm" onClick={() => toggleApprovalPanel(ev.id)} disabled={busy}>
                          <Hourglass className="h-3.5 w-3.5" strokeWidth={2} />
                          {approvalEventId === ev.id ? 'Tutup Antrean' : 'Antrean Persetujuan'}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => startEditWar(ev)} disabled={busy}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Edit
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => handleSyncRedis(ev.id)} disabled={busy}>
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} /> Sync Redis
                      </Button>
                      <Button size="sm" variant="dangerSoft" onClick={() => handleDeleteWar(ev)} disabled={busy}>
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Hapus
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {ev.items.map((it) => {
                      const pct = it.allocated_stock > 0 ? Math.round((it.remaining_stock / it.allocated_stock) * 100) : 0;
                      return (
                        <div key={it.id} className="rounded-xl border border-neutral-100 bg-stone-50/80 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-neutral-800">
                              {it.product_variant.product.name}
                              <span className="ml-1.5 font-normal text-neutral-500">({it.product_variant.name})</span>
                            </span>
                            <span className="font-semibold tabular-nums text-neutral-950">
                              {formatRupiah(it.war_price)}
                              <span className="ml-2 font-normal text-neutral-500">
                                Sisa {it.remaining_stock}/{it.allocated_stock}
                              </span>
                            </span>
                          </div>
                          <div className="mt-2.5 flex items-center gap-3">
                            <ProgressBar pct={pct} tone={pct <= 15 ? 'danger' : 'dark'} className="flex-1" />
                            <span className="w-10 text-right text-[11px] font-medium tabular-nums text-neutral-500">{pct}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {ev.checkout_mode === 'approval' && approvalEventId === ev.id && (
                    <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-violet-900">
                          <Hourglass className="h-3.5 w-3.5" strokeWidth={2} /> Antrean Persetujuan (FIFO)
                        </span>
                        <span className="text-[11px] font-medium text-violet-800">
                          {approvalEventItems.map((ei) => `Sisa stok ${ei.remaining_stock}/${ei.allocated_stock}`).join(' • ')}
                        </span>
                      </div>

                      {approvalQueue.length === 0 && (
                        <p className="mt-3 text-xs text-violet-800">
                          Belum ada pembeli yang menunggu persetujuan untuk rilis ini.
                        </p>
                      )}

                      <div className="mt-3 space-y-2">
                        {approvalQueue.map((q, idx) => (
                          <div
                            key={q.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-100 bg-white px-4 py-3"
                          >
                            <div className="min-w-0 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-neutral-950">
                                  #{(approvalMeta ? (approvalMeta.current_page - 1) * approvalMeta.per_page : 0) + idx + 1}
                                </span>
                                <span className="font-semibold text-neutral-900">{q.user?.name ?? 'Pembeli'}</span>
                                <span className="text-neutral-500">{q.user?.email}</span>
                              </div>
                              <p className="mt-1 text-neutral-500">
                                {q.order_number} • Checkout {formatDateTimeID(q.created_at)} •{' '}
                                {q.items.map((it) => `${it.product_name_snapshot} (${it.variant_name_snapshot}) × ${it.qty}`).join(', ')} •{' '}
                                <span className="font-semibold tabular-nums text-neutral-950">{formatRupiah(q.total_amount)}</span>{' '}
                                • {q.payment_method.toUpperCase()}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Button size="sm" onClick={() => handleApproveOrder(q)} disabled={busy}>
                                <UserCheck className="h-3.5 w-3.5" strokeWidth={2} /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="dangerSoft"
                                onClick={() => {
                                  setRejectTarget(q);
                                  setRejectReason('');
                                }}
                                disabled={busy}
                              >
                                <UserX className="h-3.5 w-3.5" strokeWidth={2} /> Tolak
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <Pagination
                        meta={approvalMeta}
                        onPageChange={(n) => {
                          setApprovalPage(n);
                          loadApprovals(ev.id, n, approvalPerPage).catch((err) => {
                            setError(err instanceof ApiError ? err.message : 'Gagal memuat antrean persetujuan.');
                          });
                        }}
                        onPerPageChange={(n) => {
                          setApprovalPerPage(n);
                          setApprovalPage(1);
                          loadApprovals(ev.id, 1, n).catch((err) => {
                            setError(err instanceof ApiError ? err.message : 'Gagal memuat antrean persetujuan.');
                          });
                        }}
                        itemLabel="antrean"
                        disabled={busy}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
            <Pagination
              meta={warMeta}
              onPageChange={setWarPage}
              onPerPageChange={(n) => {
                setWarPerPage(n);
                setWarPage(1);
              }}
              itemLabel="event rilis"
              disabled={busy}
            />
          </Card>
        </div>
      )}

      {tab === 'users' && (
        <Card>
          <CardHeader
            eyebrow="Pelanggan"
            title="Customer & Akses COD"
            description="Pantau pelanggan terdaftar dan kelola pemblokiran COD untuk indikasi order fiktif."
          />
          <div className="mt-5 border-t border-neutral-100">
            <div className="hidden grid-cols-[1.4fr_1.6fr_0.7fr_auto] gap-4 px-5 py-3 sm:grid sm:px-6" aria-hidden="true">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Customer</span>
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Kontak</span>
              <span className="text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Order</span>
              <span className="w-36 text-right text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">Akses COD</span>
            </div>
            <div className="divide-y divide-neutral-100">
              {customers.length === 0 && (
                <EmptyState
                  icon={Users}
                  title="Belum ada customer"
                  description="Pelanggan yang mendaftar akan tampil di sini beserta riwayat ordernya."
                />
              )}
              {customers.map((c) => (
                <div
                  key={c.id}
                  className="grid items-center gap-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:grid-cols-[1.4fr_1.6fr_0.7fr_auto] sm:gap-4 sm:px-6"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-display text-xs font-semibold uppercase text-brass-300">
                      {c.name.slice(0, 2)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-neutral-950">{c.name}</div>
                      {c.is_cod_blocked && <Badge tone="danger" className="mt-1">COD Diblokir</Badge>}
                    </div>
                  </div>
                  <div className="min-w-0 text-xs text-neutral-500">
                    <div className="truncate">{c.email}</div>
                    <div className="tabular-nums">{c.phone || '-'}</div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums text-neutral-950 sm:text-right">{c.orders_count ?? 0}</div>
                  <div className="sm:w-36 sm:text-right">
                    <Button
                      size="sm"
                      variant={c.is_cod_blocked ? 'successSoft' : 'dangerSoft'}
                      onClick={() => handleToggleCodBlock(c)}
                      disabled={busy}
                      className="w-full sm:w-auto"
                    >
                      <Ban className="h-3.5 w-3.5" strokeWidth={2} />
                      {c.is_cod_blocked ? 'Buka Blokir COD' : 'Blokir Akses COD'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <Pagination
            meta={customerMeta}
            onPageChange={setCustomerPage}
            onPerPageChange={(n) => {
              setCustomerPerPage(n);
              setCustomerPage(1);
            }}
            itemLabel="customer"
            disabled={busy}
          />
        </Card>
      )}

      {tab === 'coupons' && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card className="lg:sticky lg:top-24">
            <CardHeader
              eyebrow="Promosi"
              title={editingCouponId ? 'Edit Kupon' : 'Buat Kupon Baru'}
              description="Diskon dihitung server dari subtotal produk. Kuota terpakai saat checkout dan kembali bila pesanan batal."
              actions={
                editingCouponId ? (
                  <Button size="sm" variant="secondary" onClick={cancelEditCoupon}>
                    <X className="h-3.5 w-3.5" strokeWidth={2} /> Batal Edit
                  </Button>
                ) : undefined
              }
            />
            <form onSubmit={handleSubmitCoupon} className="space-y-4 px-5 pb-6 pt-5 sm:px-6">
              <Field label="Kode Kupon *" hint="Huruf, angka, tanda hubung, garis bawah. Disimpan huruf besar.">
                <Input
                  required
                  placeholder="Mis. HEMAT10"
                  value={couponForm.code}
                  onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })}
                  maxLength={50}
                  className="font-mono uppercase"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tipe *">
                  <Select
                    value={couponForm.type}
                    onChange={(e) =>
                      setCouponForm({ ...couponForm, type: e.target.value as CouponForm['type'] })
                    }
                    className="py-2 text-xs"
                    aria-label="Tipe kupon"
                  >
                    <option value="percent">Persen (%)</option>
                    <option value="fixed">Nominal (Rp)</option>
                  </Select>
                </Field>
                <Field label={couponForm.type === 'percent' ? 'Nilai (%) *' : 'Nilai (Rp) *'}>
                  <Input
                    type="number"
                    required
                    min={1}
                    max={couponForm.type === 'percent' ? 100 : undefined}
                    value={couponForm.value}
                    onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })}
                    className="py-2 text-xs tabular-nums"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Min. Belanja (Rp)">
                  <Input
                    type="number"
                    min={0}
                    value={couponForm.min_purchase}
                    onChange={(e) => setCouponForm({ ...couponForm, min_purchase: e.target.value })}
                    className="py-2 text-xs tabular-nums"
                  />
                </Field>
                {couponForm.type === 'percent' && (
                  <Field label="Maks. Diskon (Rp)" hint="Kosong = tanpa batas">
                    <Input
                      type="number"
                      min={1}
                      value={couponForm.max_discount}
                      onChange={(e) => setCouponForm({ ...couponForm, max_discount: e.target.value })}
                      className="py-2 text-xs tabular-nums"
                    />
                  </Field>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kuota Total" hint="Kosong = tanpa batas">
                  <Input
                    type="number"
                    min={1}
                    value={couponForm.quota}
                    onChange={(e) => setCouponForm({ ...couponForm, quota: e.target.value })}
                    className="py-2 text-xs tabular-nums"
                  />
                </Field>
                <Field label="Batas / Pengguna" hint="Kosong = tanpa batas">
                  <Input
                    type="number"
                    min={1}
                    value={couponForm.per_user_limit}
                    onChange={(e) => setCouponForm({ ...couponForm, per_user_limit: e.target.value })}
                    className="py-2 text-xs tabular-nums"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Mulai Berlaku">
                  <Input
                    type="datetime-local"
                    value={couponForm.starts_at}
                    onChange={(e) => setCouponForm({ ...couponForm, starts_at: e.target.value })}
                    className="py-2 text-xs"
                  />
                </Field>
                <Field label="Berakhir">
                  <Input
                    type="datetime-local"
                    value={couponForm.expires_at}
                    onChange={(e) => setCouponForm({ ...couponForm, expires_at: e.target.value })}
                    className="py-2 text-xs"
                  />
                </Field>
              </div>
              <Field label="Berlaku Untuk">
                <Select
                  value={couponForm.applies_to}
                  onChange={(e) =>
                    setCouponForm({ ...couponForm, applies_to: e.target.value as CouponForm['applies_to'] })
                  }
                  className="py-2 text-xs"
                  aria-label="Cakupan kupon"
                >
                  <option value="all">Semua Produk (termasuk rilis)</option>
                  <option value="regular_only">Produk Reguler Saja</option>
                </Select>
              </Field>
              <Switch
                checked={couponForm.is_active}
                onChange={(checked) => setCouponForm({ ...couponForm, is_active: checked })}
                label="Kupon aktif"
                description="Kupon nonaktif ditolak saat preview dan checkout."
              />
              <Button type="submit" className="w-full" disabled={busy}>
                {editingCouponId ? (
                  <>
                    <CheckCheck className="h-4 w-4" strokeWidth={2} /> Simpan Perubahan
                  </>
                ) : (
                  <>
                    <TicketPercent className="h-4 w-4" strokeWidth={2} /> Buat Kupon
                  </>
                )}
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader
              eyebrow="Promosi"
              title="Daftar Kupon"
              description="Kupon yang sudah pernah dipakai tidak bisa dihapus — nonaktifkan sebagai gantinya."
            />
            <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100">
              {coupons.length === 0 && (
                <EmptyState
                  icon={TicketPercent}
                  title="Belum ada kupon"
                  description="Buat kupon pertama lewat form di samping untuk mulai memberi diskon saat checkout."
                />
              )}
              {coupons.map((c) => {
                const status = couponStatus(c);
                const quotaPct =
                  c.quota !== null && c.quota > 0 ? Math.round((c.used_count / c.quota) * 100) : 0;
                return (
                  <div key={c.id} className="space-y-3 px-5 py-4 transition-colors duration-150 hover:bg-stone-50/70 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-sm font-semibold tracking-tight text-neutral-950">{c.code}</span>
                          <Badge tone={status.tone}>{status.label}</Badge>
                          {c.applies_to === 'regular_only' && <Badge tone="info">Reguler Saja</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-neutral-500">
                          Diskon {couponValueLabel(c)} • Min. belanja {formatRupiah(c.min_purchase)}
                          {c.per_user_limit !== null ? ` • Maks ${c.per_user_limit}×/pengguna` : ''}
                          {c.starts_at ? ` • Mulai ${formatDateTimeID(c.starts_at)}` : ''}
                          {c.expires_at ? ` • Berakhir ${formatDateTimeID(c.expires_at)}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => startEditCoupon(c)} disabled={busy}>
                          <Pencil className="h-3.5 w-3.5" strokeWidth={2} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={c.is_active ? 'dangerSoft' : 'successSoft'}
                          onClick={() => handleToggleCouponActive(c)}
                          disabled={busy}
                        >
                          {c.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </Button>
                        <Button size="sm" variant="dangerSoft" onClick={() => setCouponToDelete(c)} disabled={busy}>
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={2} /> Hapus
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-medium tabular-nums text-neutral-500">
                        Terpakai {c.used_count}
                        {c.quota !== null ? `/${c.quota}` : ' (tanpa batas kuota)'}
                      </span>
                      {c.quota !== null && (
                        <ProgressBar pct={quotaPct} tone={quotaPct >= 100 ? 'danger' : 'dark'} className="max-w-48 flex-1" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <Pagination
              meta={couponMeta}
              onPageChange={setCouponPage}
              onPerPageChange={(n) => {
                setCouponPerPage(n);
                setCouponPage(1);
              }}
              itemLabel="kupon"
              disabled={busy}
            />
          </Card>
        </div>
      )}

      {tab === 'reviews' && <AdminReviewsPanel />}

      <ConfirmModal
        open={productToDelete !== null}
        title="Nonaktifkan produk?"
        description={`Produk "${productToDelete?.name ?? ''}" akan dinonaktifkan dan tidak tampil lagi di katalog pembeli. Data produk, varian, dan riwayat pesanan tetap tersimpan, dan produk bisa diaktifkan kembali lewat Edit.`}
        confirmLabel="Nonaktifkan Produk"
        busy={busy}
        onConfirm={confirmDeleteProduct}
        onClose={() => setProductToDelete(null)}
      />

      <ConfirmModal
        open={categoryToDelete !== null}
        title="Hapus kategori?"
        description={`Kategori "${categoryToDelete?.name ?? ''}" akan dihapus permanen. Bila masih dipakai produk aktif, penghapusan akan ditolak — pindahkan atau nonaktifkan produknya terlebih dahulu.`}
        confirmLabel="Hapus Kategori"
        busy={busy}
        onConfirm={confirmDeleteCategory}
        onClose={() => setCategoryToDelete(null)}
      />

      <ConfirmModal
        open={warToDelete !== null}
        title="Hapus event rilis?"
        description={`Event rilis "${warToDelete?.title ?? ''}" akan dihapus permanen beserta kuota stoknya. Tindakan ini tidak bisa dibatalkan.`}
        confirmLabel="Hapus Event"
        busy={busy}
        onConfirm={confirmDeleteWar}
        onClose={() => setWarToDelete(null)}
      />

      <ConfirmModal
        open={couponToDelete !== null}
        title="Hapus kupon?"
        description={`Kupon "${couponToDelete?.code ?? ''}" akan dihapus permanen. Bila kupon sudah pernah dipakai, penghapusan akan ditolak — nonaktifkan kupon sebagai gantinya.`}
        confirmLabel="Hapus Kupon"
        busy={busy}
        onConfirm={confirmDeleteCoupon}
        onClose={() => setCouponToDelete(null)}
      />

      <ConfirmModal
        open={refundTarget !== null}
        title={
          refundTarget?.refund_status === 'failed'
            ? `Coba refund lagi pesanan ${refundTarget.order_number}?`
            : `Refund pesanan ${refundTarget?.order_number ?? ''}?`
        }
        description="Dana yang sudah dibayar pembeli akan dikembalikan penuh. Pesanan yang sudah di-refund tidak dapat dikirim lagi."
        confirmLabel={refundTarget?.refund_status === 'failed' ? 'Ya, Coba Refund Lagi' : 'Ya, Proses Refund'}
        busy={busy}
        onConfirm={confirmRefundOrder}
        onClose={() => setRefundTarget(null)}
      >
        {refundTarget && (
          <dl className="mt-4 space-y-2 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-500">Nominal refund</dt>
              <dd className="font-display font-semibold tabular-nums text-neutral-950">
                {formatRupiah(refundTarget.total_amount)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-500">Metode bayar pesanan</dt>
              <dd className="font-medium text-neutral-900">{refundTarget.payment_method.toUpperCase()}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-500">Metode refund</dt>
              <dd className="text-right font-medium text-neutral-900">{describeRefundMethod(refundTarget)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-neutral-500">Rekening tujuan</dt>
              <dd className="text-right font-medium text-neutral-900">
                {formatRefundAccount(getRefundAccount(refundTarget))}
              </dd>
            </div>
            {(needsRefundAccount(refundTarget) || needsRefundChoice(refundTarget)) && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                Pembeli belum melengkapi data refund (rekening tujuan / pilihan jalur COD). Server akan menolak
                pemrosesan sampai data tersebut diisi pembeli dari halaman pesanan mereka.
              </p>
            )}
            {refundTarget.refund_status === 'failed' && refundTarget.refund_failure_reason && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-neutral-500">Kegagalan sebelumnya</dt>
                <dd className="text-right font-medium text-red-700">{refundTarget.refund_failure_reason}</dd>
              </div>
            )}
            <p className="border-t border-neutral-200/80 pt-2 text-xs leading-relaxed text-neutral-500">
              Stok produk dan kuota rilis dari pesanan ini akan dikembalikan agar dapat dijual kembali. Untuk refund
              VA/COD, pembeli mungkin perlu mengisi rekening tujuan atau memilih saldo toko sebelum dana terkirim.
            </p>
          </dl>
        )}
      </ConfirmModal>

      <ConfirmModal
        open={manualConfirmTarget !== null}
        title={`Konfirmasi lunas pesanan ${manualConfirmTarget?.order_number ?? ''}?`}
        description="Pastikan dana transfer sudah benar-benar masuk ke rekening toko dengan nominal yang tepat sebelum mengonfirmasi. Pesanan akan berubah menjadi lunas dan bisa diproses."
        confirmLabel="Ya, Konfirmasi Lunas"
        busy={busy}
        onConfirm={confirmManualPayment}
        onClose={() => setManualConfirmTarget(null)}
      >
        {manualConfirmTarget && (
          <div className="mt-4 space-y-3 rounded-2xl border border-neutral-200/90 bg-stone-50/80 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-neutral-500">Nominal pesanan</span>
              <span className="font-display font-semibold tabular-nums text-neutral-950">
                {formatRupiah(manualConfirmTarget.total_amount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-neutral-500">Pembeli</span>
              <span className="font-medium text-neutral-900">{manualConfirmTarget.user?.name ?? '-'}</span>
            </div>
            {manualConfirmTarget.manual_proof_url && (
              <a
                href={manualConfirmTarget.manual_proof_url}
                target="_blank"
                rel="noopener noreferrer"
                className="relative block h-44 w-full overflow-hidden rounded-xl border border-neutral-200 bg-white"
              >
                <Image
                  src={manualConfirmTarget.manual_proof_url}
                  alt={`Bukti transfer ${manualConfirmTarget.order_number}`}
                  fill
                  sizes="400px"
                  className="object-contain"
                  unoptimized
                />
              </a>
            )}
          </div>
        )}
      </ConfirmModal>

      {manualRejectTarget !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-950/45 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Tolak bukti transfer"
          onClick={() => {
            if (!busy) setManualRejectTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-semibold tracking-tight text-neutral-950">
              Tolak bukti transfer pesanan {manualRejectTarget.order_number}?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Pembeli akan diminta memeriksa transfernya dan mengunggah ulang bukti yang benar. Pesanan tetap
              menunggu pembayaran sampai batas waktunya.
            </p>
            {manualRejectTarget.manual_proof_url && (
              <a
                href={manualRejectTarget.manual_proof_url}
                target="_blank"
                rel="noopener noreferrer"
                className="relative mt-4 block h-40 w-full overflow-hidden rounded-xl border border-neutral-200 bg-stone-50"
              >
                <Image
                  src={manualRejectTarget.manual_proof_url}
                  alt={`Bukti transfer ${manualRejectTarget.order_number}`}
                  fill
                  sizes="400px"
                  className="object-contain"
                  unoptimized
                />
              </a>
            )}
            <div className="mt-4">
              <Field label="Alasan penolakan (opsional, terlihat oleh pembeli)">
                <Textarea
                  value={manualRejectReason}
                  onChange={(e) => setManualRejectReason(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="Mis. nominal transfer tidak sesuai / bukti tidak terbaca."
                />
              </Field>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setManualRejectTarget(null)} disabled={busy}>
                Batal
              </Button>
              <Button variant="dangerSoft" onClick={confirmRejectManualProof} disabled={busy}>
                <X className="h-3.5 w-3.5" strokeWidth={2} />
                {busy ? 'Menolak...' : 'Tolak Bukti'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {rejectTarget !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-950/45 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Tolak pesanan dari antrean persetujuan"
          onClick={() => {
            if (!busy) setRejectTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-semibold tracking-tight text-neutral-950">
              Tolak pesanan {rejectTarget.order_number}?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Pesanan dari {rejectTarget.user?.name ?? 'pembeli'} akan dikeluarkan dari antrean persetujuan dan
              tidak dapat dilanjutkan ke pembayaran. Stok tidak terpengaruh.
            </p>
            <div className="mt-4">
              <Field label="Alasan penolakan (opsional, terlihat oleh pembeli)">
                <Textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="Mis. stok sudah dialokasikan untuk pembeli lain."
                />
              </Field>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setRejectTarget(null)} disabled={busy}>
                Batal
              </Button>
              <Button variant="dangerSoft" onClick={confirmRejectOrder} disabled={busy}>
                <UserX className="h-3.5 w-3.5" strokeWidth={2} />
                {busy ? 'Menolak...' : 'Tolak Pesanan'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
