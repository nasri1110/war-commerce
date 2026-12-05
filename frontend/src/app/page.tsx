'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Zap } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { CountdownTimer } from '@/components/CountdownTimer';
import { WishlistButton } from '@/components/WishlistButton';
import type { Product, WarEvent, WarEventItem } from '@/types/api';

export default function HomePage() {
  const { user, refreshCart } = useAuth();
  const router = useRouter();
  const [warEvents, setWarEvents] = useState<WarEvent[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [serverTime, setServerTime] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [busyVariantId, setBusyVariantId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const loadingCatalogRef = useRef(false);

  const loadCatalog = useCallback(async () => {
    // Polling tidak boleh menumpuk request: respons lama bisa menimpa stok terbaru.
    if (loadingCatalogRef.current) return;
    loadingCatalogRef.current = true;
    try {
      const [warRes, prodRes] = await Promise.all([
        apiFetch<WarEvent[]>('/war-events'),
        apiFetch<{ data: Product[] }>('/products'),
      ]);
      setWarEvents(warRes.data);
      setServerTime(warRes.meta.server_time);
      setProducts(prodRes.data.data || []);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal memuat katalog.' });
    } finally {
      loadingCatalogRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Refresh war stock figures periodically while a release is live.
  useEffect(() => {
    if (!warEvents.some((event) => event.is_live_now)) {
      return;
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadCatalog();
      }
    }, 10000);

    return () => clearInterval(timer);
  }, [warEvents, loadCatalog]);

  const handleWarAction = async (item: WarEventItem, redirectToCheckout: boolean) => {
    if (!user) {
      router.push('/login');
      return;
    }

    setBusyItemId(item.id);
    setFeedback(null);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({
          product_variant_id: item.product_variant.id,
          war_event_item_id: item.id,
          qty: 1,
        }),
      });
      await refreshCart();
      if (redirectToCheckout) {
        router.push('/checkout');
      } else {
        setFeedback({ type: 'ok', text: `${item.product_variant.product.name} ditambahkan ke tas belanja.` });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memproses item rilis.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleAddRegular = async (product: Product) => {
    if (!user) {
      router.push('/login');
      return;
    }

    const firstVariant = product.variants.find((v) => v.is_active && v.stock_regular > 0);
    if (!firstVariant) {
      setFeedback({ type: 'err', text: 'Stok produk sedang habis.' });
      return;
    }

    setBusyVariantId(firstVariant.id);
    setFeedback(null);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ product_variant_id: firstVariant.id, qty: 1 }),
      });
      await refreshCart();
      setFeedback({ type: 'ok', text: `${product.name} (${firstVariant.name}) ditambahkan ke tas belanja.` });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menambahkan ke tas belanja.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyVariantId(null);
    }
  };

  const liveEvents = warEvents.filter((e) => e.is_live_now);
  const upcomingEvents = warEvents.filter((e) => !e.is_live_now && e.status === 'scheduled');

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-64 animate-pulse rounded-md bg-neutral-200/70" />
        <div className="grid gap-6 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-80 animate-pulse rounded-md bg-neutral-200/70" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-14">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-md border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-neutral-300 bg-white text-neutral-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-medium underline">
            Tutup
          </button>
        </div>
      )}

      {/* Active Flash Release Section */}
      {liveEvents.map((event) => (
        <section key={event.id} className="space-y-6">
          <div className="flex flex-col gap-4 border-b border-neutral-200 pb-6 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-red-700">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />
                Sedang berlangsung
              </div>
              <h1 className="font-display text-4xl font-semibold tracking-tight text-neutral-950 md:text-5xl">{event.title}</h1>
              <p className="max-w-2xl text-sm leading-relaxed text-neutral-600">{event.description}</p>
              <p className="text-xs text-neutral-500">
                Batas bayar {event.payment_timeout_minutes} menit. {event.allow_cod ? 'COD tersedia.' : 'Khusus QRIS & Virtual Account.'}
              </p>
              {event.checkout_mode === 'approval' && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-violet-500" aria-hidden="true" />
                  Persetujuan Admin — checkout masuk antrean, bayar setelah disetujui
                </span>
              )}
            </div>

            <div className="flex flex-col items-start gap-2.5 md:items-end">
              <CountdownTimer targetIso={event.end_at} serverTimeIso={serverTime} label="Berakhir dalam" size="lg" />
              <Link
                href={`/war/${event.slug}`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-900 hover:underline"
              >
                Lihat halaman rilis <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {event.items.map((item) => {
              const pct = item.allocated_stock > 0 ? Math.round((item.remaining_stock / item.allocated_stock) * 100) : 0;
              const soldOut = item.remaining_stock <= 0;

              return (
                <div
                  key={item.id}
                  className="group flex flex-col justify-between rounded-md border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-400"
                >
                  <div>
                    <div className="relative mb-4 aspect-[4/3] overflow-hidden rounded bg-neutral-100">
                      {item.product_variant.product.thumbnail_url && (
                        <Image
                          src={item.product_variant.product.thumbnail_url}
                          alt={item.product_variant.product.name}
                          fill
                          sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                          className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      )}
                      <span className="absolute left-2.5 top-2.5 rounded bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-neutral-900 border border-neutral-200">
                        Maks. {item.max_qty_per_user} per akun
                      </span>
                      <WishlistButton
                        productId={item.product_variant.product.id}
                        productName={item.product_variant.product.name}
                        className="absolute right-2.5 top-2.5 z-10 shadow-soft"
                        onError={(text) => setFeedback({ type: 'err', text })}
                      />
                    </div>

                    <h3 className="font-semibold text-neutral-950">{item.product_variant.product.name}</h3>
                    <p className="mt-0.5 text-xs text-neutral-500">{item.product_variant.name}</p>

                    <div className="mt-3 flex items-baseline gap-2.5 tabular-nums">
                      <span className="font-display text-lg font-bold text-neutral-950">{formatRupiah(item.war_price)}</span>
                      {item.product_variant.regular_price && (
                        <span className="text-xs text-neutral-400 line-through">
                          {formatRupiah(item.product_variant.regular_price)}
                        </span>
                      )}
                    </div>

                    <div className="mt-4">
                      <div className="mb-1.5 flex justify-between text-[11px] text-neutral-500">
                        <span className={soldOut ? 'font-semibold text-red-700' : ''}>
                          {soldOut ? 'Stok Habis' : `Tersisa ${item.remaining_stock} dari ${item.allocated_stock}`}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1 overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className={`h-full transition-all ${soldOut ? 'bg-neutral-300' : 'bg-neutral-950'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={soldOut || busyItemId === item.id}
                      onClick={() => handleWarAction(item, false)}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-neutral-300 bg-white px-3 py-2.5 text-xs font-medium text-neutral-900 hover:border-neutral-950 disabled:opacity-40 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" /> Tas
                    </button>
                    <button
                      type="button"
                      disabled={soldOut || busyItemId === item.id}
                      onClick={() => handleWarAction(item, true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded bg-neutral-950 px-3 py-2.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40 transition-colors"
                    >
                      {!soldOut && <Zap className="h-3.5 w-3.5" />}
                      {soldOut ? 'Habis' : 'Beli Langsung'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {/* Upcoming Releases */}
      {upcomingEvents.length > 0 && (
        <section className="space-y-4">
          <div className="border-b border-neutral-200 pb-3">
            <h2 className="font-display text-xl font-semibold tracking-tight text-neutral-950">Jadwal Rilis Mendatang</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {upcomingEvents.map((event) => (
              <Link
                key={event.id}
                href={`/war/${event.slug}`}
                className="flex flex-col justify-between rounded-md border border-neutral-200 bg-white p-5 hover:border-neutral-400 transition-colors"
              >
                <div>
                  <span className="text-xs font-semibold text-neutral-500">
                    Segera dirilis
                  </span>
                  <h3 className="mt-1.5 text-base font-semibold text-neutral-950">{event.title}</h3>
                  <p className="mt-1 text-sm text-neutral-600">{event.description}</p>
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-4">
                  <CountdownTimer targetIso={event.start_at} serverTimeIso={serverTime} label="Dibuka dalam" />
                  <span className="text-sm font-medium text-neutral-900">Lihat pratinjau</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Regular Catalog */}
      <section className="space-y-5">
        <div className="flex items-end justify-between border-b border-neutral-200 pb-3">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-neutral-950">Katalog Reguler</h2>
          </div>
        </div>

        {products.length === 0 && (
          <div className="rounded-md border border-neutral-200 bg-white p-12 text-center text-sm text-neutral-500">
            Belum ada produk di katalog reguler.
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => {
            const minPrice = product.variants.length
              ? Math.min(...product.variants.map((v) => v.price))
              : 0;
            const totalStock = product.variants.reduce((sum, v) => sum + v.stock_regular, 0);
            const firstAvailable = product.variants.find((v) => v.is_active && v.stock_regular > 0);
            const addingThis = firstAvailable ? busyVariantId === firstAvailable.id : false;

            return (
              <div
                key={product.id}
                className="group flex flex-col justify-between rounded-md border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-400"
              >
                <div>
                  <Link href={`/products/${product.slug}`} className="relative block aspect-[4/3] overflow-hidden rounded bg-neutral-100">
                    {product.thumbnail_url && (
                      <Image
                        src={product.thumbnail_url}
                        alt={product.name}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    )}
                  </Link>
                  <div className="mt-4">
                    {product.category && (
                      <span className="text-[10px] font-medium text-neutral-500">
                        {product.category.name}
                      </span>
                    )}
                    <Link href={`/products/${product.slug}`}>
                      <h3 className="mt-0.5 font-semibold text-neutral-950 group-hover:underline">{product.name}</h3>
                    </Link>
                    <p className="mt-1 line-clamp-2 text-xs text-neutral-500">{product.description}</p>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-3.5">
                  <div>
                    <div className="text-sm font-bold tabular-nums text-neutral-950">{formatRupiah(minPrice)}</div>
                    <div className="text-[11px] text-neutral-500">Stok: {totalStock}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <WishlistButton
                      productId={product.id}
                      productName={product.name}
                      onError={(text) => setFeedback({ type: 'err', text })}
                    />
                    <Link
                      href={`/products/${product.slug}`}
                      className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-900 hover:text-neutral-950"
                    >
                      Detail
                    </Link>
                    <button
                      type="button"
                      disabled={totalStock <= 0 || addingThis}
                      onClick={() => handleAddRegular(product)}
                      className="inline-flex items-center justify-center gap-1.5 rounded bg-neutral-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> {addingThis ? 'Menambah...' : 'Tas'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
