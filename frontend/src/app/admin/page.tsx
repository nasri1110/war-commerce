'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatDateTimeID, formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { StatusBadge } from '@/components/StatusBadge';
import type { Order, Product, User, WarEvent } from '@/types/api';

type Tab = 'orders' | 'products' | 'war' | 'users';

export default function AdminDashboardPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('orders');

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warEvents, setWarEvents] = useState<WarEvent[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [resiInputs, setResiInputs] = useState<Record<number, string>>({});
  const [statusFilter, setStatusFilter] = useState<string>('');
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

  const [newProduct, setNewProduct] = useState({
    name: '',
    description: '',
    sku: '',
    variant_name: 'Default',
    price: 250000,
    weight_gram: 500,
    stock_regular: 20,
  });

  const [newWar, setNewWar] = useState({
    title: '',
    description: '',
    start_at: '',
    end_at: '',
    allow_cod: false,
    payment_timeout_minutes: 15,
    status: 'active',
    product_variant_id: 0,
    war_price: 150000,
    allocated_stock: 25,
    max_qty_per_user: 1,
  });

  const loadAll = useCallback(async () => {
    try {
      const orderPath = statusFilter ? `/admin/orders?status=${statusFilter}` : '/admin/orders';
      const [ordRes, prodRes, warRes, usrRes] = await Promise.all([
        apiFetch<{ data: Order[] }>(orderPath),
        apiFetch<{ data: Product[] }>('/admin/products'),
        apiFetch<{ data: WarEvent[] }>('/admin/war-events'),
        apiFetch<{ data: User[] }>('/admin/users'),
      ]);
      setOrders(ordRes.data.data || []);
      const prodList = prodRes.data.data || [];
      setProducts(prodList);
      setWarEvents(warRes.data.data || []);
      setCustomers(usrRes.data.data || []);

      const firstVariantId = prodList[0]?.variants[0]?.id || 0;
      setNewWar((prev) => (prev.product_variant_id === 0 ? { ...prev, product_variant_id: firstVariantId } : prev));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat panel admin.');
    }
  }, [statusFilter]);

  useEffect(() => {
    if (!isLoading) {
      if (!user || (user.role !== 'admin' && user.role !== 'owner')) {
        router.push('/');
        return;
      }
      loadAll();
    }
  }, [user, isLoading, router, loadAll]);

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

  const handleCreateProduct = (e: React.FormEvent) => {
    e.preventDefault();
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          name: newProduct.name,
          description: newProduct.description,
          variants: [
            {
              sku: newProduct.sku,
              name: newProduct.variant_name,
              price: Number(newProduct.price),
              weight_gram: Number(newProduct.weight_gram),
              stock_regular: Number(newProduct.stock_regular),
            },
          ],
        }),
      });
      setNewProduct({ name: '', description: '', sku: '', variant_name: 'Default', price: 250000, weight_gram: 500, stock_regular: 20 });
      setFeedback('Produk baru berhasil dibuat.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat produk.');
    }
    });
  };

  const handleCreateWar = (e: React.FormEvent) => {
    e.preventDefault();
    return withBusy(async () => {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/admin/war-events', {
        method: 'POST',
        body: JSON.stringify({
          title: newWar.title,
          description: newWar.description,
          start_at: new Date(newWar.start_at).toISOString(),
          end_at: new Date(newWar.end_at).toISOString(),
          allow_cod: newWar.allow_cod,
          payment_timeout_minutes: Number(newWar.payment_timeout_minutes),
          status: newWar.status,
          items: [
            {
              product_variant_id: Number(newWar.product_variant_id),
              war_price: Number(newWar.war_price),
              allocated_stock: Number(newWar.allocated_stock),
              max_qty_per_user: Number(newWar.max_qty_per_user),
            },
          ],
        }),
      });
      setFeedback('Event rilis dibuat & stok Redis disinkronkan.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat event rilis.');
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

  if (isLoading || !user) return <div className="h-48 animate-pulse rounded-md bg-neutral-200/70" />;

  const allVariants = products.flatMap((p) =>
    p.variants.map((v) => ({ id: v.id, label: `${p.name} — ${v.name} (${v.sku})` })),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-500">Operasional</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">Panel Admin</h1>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-md border border-neutral-200 bg-white p-1">
          {[
            { id: 'orders', label: `Pesanan (${orders.length})` },
            { id: 'products', label: `Produk (${products.length})` },
            { id: 'war', label: `Rilis (${warEvents.length})` },
            { id: 'users', label: `Customer & COD (${customers.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as Tab)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t.id ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{feedback}</div>}
      {error && <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}

      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900"
            >
              <option value="">Semua Status</option>
              <option value="pending_payment">Pending Payment</option>
              <option value="paid">Paid</option>
              <option value="processing">Processing</option>
              <option value="shipped">Shipped</option>
              <option value="completed">Completed</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
            {orders.length === 0 && <p className="p-4 text-sm text-neutral-500">Belum ada pesanan pada filter ini.</p>}
            {orders.map((order) => (
              <div key={order.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-semibold text-neutral-950">{order.order_number}</span>
                    <span className="ml-3 text-xs text-neutral-500">
                      {order.user?.name} ({order.payment_method.toUpperCase()})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold tabular-nums text-neutral-950">{formatRupiah(order.total_amount)}</span>
                    <StatusBadge status={order.status} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {order.status === 'paid' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateOrderStatus(order.id, 'processing')}
                      disabled={busy}
                      className="rounded bg-neutral-950 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                    >
                      Proses Packing
                    </button>
                  )}

                  {(order.status === 'paid' || order.status === 'processing') && (
                    <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
                      <input
                        placeholder="Masukkan Nomor Resi"
                        value={resiInputs[order.id] ?? ''}
                        onChange={(e) => setResiInputs({ ...resiInputs, [order.id]: e.target.value })}
                        className="min-w-0 flex-1 sm:flex-initial rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleShipOrder(order.id)}
                      disabled={busy}
                        className="rounded bg-neutral-950 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                      >
                        Kirim & Simpan Resi
                      </button>
                    </div>
                  )}

                  {order.status === 'shipped' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateOrderStatus(order.id, 'completed')}
                      disabled={busy}
                      className="rounded bg-neutral-950 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                    >
                      Tandai Selesai
                    </button>
                  )}

                  {(order.status === 'pending_payment' || order.status === 'paid' || order.status === 'processing') && (
                    <button
                      type="button"
                      onClick={() => handleUpdateOrderStatus(order.id, 'cancelled')}
                      disabled={busy}
                      className="rounded border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50"
                    >
                      Batalkan & Pulihkan Stok
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateProduct} className="h-fit rounded-md border border-neutral-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-950">Tambah Produk Baru</h2>
            <input
              required
              placeholder="Nama Produk"
              value={newProduct.name}
              onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <textarea
              placeholder="Deskripsi"
              value={newProduct.description}
              onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                placeholder="SKU Unik"
                value={newProduct.sku}
                onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
              />
              <input
                required
                placeholder="Nama Varian"
                value={newProduct.variant_name}
                onChange={(e) => setNewProduct({ ...newProduct, variant_name: e.target.value })}
                className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
              />
              <input
                type="number"
                required
                placeholder="Harga"
                value={newProduct.price}
                onChange={(e) => setNewProduct({ ...newProduct, price: Number(e.target.value) })}
                className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
              />
              <input
                type="number"
                required
                placeholder="Stok Reguler"
                value={newProduct.stock_regular}
                onChange={(e) => setNewProduct({ ...newProduct, stock_regular: Number(e.target.value) })}
                className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
              />
            </div>
            <button type="submit" disabled={busy} className="w-full rounded bg-neutral-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Menyimpan...' : 'Simpan Produk'}
            </button>
          </form>

          <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white lg:col-span-2">
            {products.length === 0 && <p className="p-4 text-sm text-neutral-500">Belum ada produk.</p>}
            {products.map((p) => (
              <div key={p.id} className="p-4">
                <div className="font-semibold text-neutral-950">{p.name}</div>
                <div className="mt-2 space-y-1">
                  {p.variants.map((v) => (
                    <div key={v.id} className="flex justify-between text-xs text-neutral-500">
                      <span>
                        [{v.sku}] {v.name}
                      </span>
                      <span className="font-medium tabular-nums text-neutral-900">
                        {formatRupiah(v.price)} • Stok: {v.stock_regular}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'war' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateWar} className="h-fit rounded-md border border-neutral-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-950">Jadwalkan Rilis Terbatas</h2>
            <input
              required
              placeholder="Judul Rilis"
              value={newWar.title}
              onChange={(e) => setNewWar({ ...newWar, title: e.target.value })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
            <select
              value={newWar.product_variant_id}
              onChange={(e) => setNewWar({ ...newWar, product_variant_id: Number(e.target.value) })}
              className="w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            >
              {allVariants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="text-[11px] text-neutral-600">
                Mulai
                <input
                  type="datetime-local"
                  required
                  value={newWar.start_at}
                  onChange={(e) => setNewWar({ ...newWar, start_at: e.target.value })}
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs text-neutral-950"
                />
              </label>
              <label className="text-[11px] text-neutral-600">
                Berakhir
                <input
                  type="datetime-local"
                  required
                  value={newWar.end_at}
                  onChange={(e) => setNewWar({ ...newWar, end_at: e.target.value })}
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs text-neutral-950"
                />
              </label>
              <label className="text-[11px] text-neutral-600">
                Harga Rilis (Rp)
                <input
                  type="number"
                  required
                  value={newWar.war_price}
                  onChange={(e) => setNewWar({ ...newWar, war_price: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs text-neutral-950"
                />
              </label>
              <label className="text-[11px] text-neutral-600">
                Kuota Stok
                <input
                  type="number"
                  required
                  value={newWar.allocated_stock}
                  onChange={(e) => setNewWar({ ...newWar, allocated_stock: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs text-neutral-950"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-neutral-700">
              <input
                type="checkbox"
                checked={newWar.allow_cod}
                onChange={(e) => setNewWar({ ...newWar, allow_cod: e.target.checked })}
              />
              Izinkan COD untuk rilis ini
            </label>
            <button type="submit" disabled={busy} className="w-full rounded bg-neutral-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? 'Menyimpan...' : 'Simpan & Sync Redis'}
            </button>
          </form>

          <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white lg:col-span-2">
            {warEvents.length === 0 && <p className="p-4 text-sm text-neutral-500">Belum ada event rilis.</p>}
            {warEvents.map((ev) => (
              <div key={ev.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-neutral-950">{ev.title}</span>
                    <span className="ml-2 rounded border border-neutral-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-neutral-700">
                      {ev.status}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSyncRedis(ev.id)}
                      disabled={busy}
                    className="inline-flex items-center gap-1 rounded border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:border-neutral-900"
                  >
                    <RefreshCw className="h-3 w-3" /> Sync Redis
                  </button>
                </div>
                <div className="text-xs text-neutral-500">
                  {formatDateTimeID(ev.start_at)} — {formatDateTimeID(ev.end_at)} • COD: {ev.allow_cod ? 'Ya' : 'Tidak'}
                </div>
                {ev.items.map((it) => (
                  <div key={it.id} className="flex flex-wrap justify-between gap-2 rounded border border-neutral-200 bg-stone-50 px-3 py-2 text-xs">
                    <span className="text-neutral-800">
                      {it.product_variant.product.name} ({it.product_variant.name})
                    </span>
                    <span className="font-semibold tabular-nums text-neutral-950">
                      {formatRupiah(it.war_price)} • Sisa {it.remaining_stock}/{it.allocated_stock}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="divide-y divide-neutral-200 rounded-md border border-neutral-200 bg-white">
          {customers.length === 0 && <p className="p-4 text-sm text-neutral-500">Belum ada customer terdaftar.</p>}
          {customers.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <div className="font-semibold text-neutral-950">{c.name}</div>
                <div className="text-xs text-neutral-500">
                  {c.email} • {c.phone || '-'} • Total Order: {c.orders_count ?? 0}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleToggleCodBlock(c)}
                      disabled={busy}
                className={`rounded border px-3 py-1.5 text-xs font-medium ${
                  c.is_cod_blocked
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {c.is_cod_blocked ? 'Buka Blokir COD' : 'Blokir Akses COD'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
