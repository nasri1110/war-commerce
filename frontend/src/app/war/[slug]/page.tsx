'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import { ProductImage } from '@/components/ui/ProductImage';
import { useRouter } from 'next/navigation';
import { Plus, RefreshCw, Zap } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { CountdownTimer } from '@/components/CountdownTimer';
import type { WarEvent, WarEventItem } from '@/types/api';

export default function WarEventDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { user, refreshCart } = useAuth();
  const router = useRouter();

  const [event, setEvent] = useState<WarEvent | null>(null);
  const [serverTime, setServerTime] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadingEventRef = useRef(false);

  const loadEvent = useCallback(async () => {
    // Polling 4 detik tidak boleh menumpuk request saat server lambat:
    // respons lama yang tiba belakangan bisa menimpa angka stok terbaru.
    if (loadingEventRef.current) return;
    loadingEventRef.current = true;
    try {
      const res = await apiFetch<WarEvent>(`/war-events/${slug}`);
      setEvent(res.data);
      setServerTime(res.meta.server_time);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Rilis tidak ditemukan.');
    } finally {
      loadingEventRef.current = false;
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadEvent();
  }, [loadEvent]);

  // Keep stock figures fresh during a live war without manual refresh.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadEvent();
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [loadEvent]);

  const handleAction = async (item: WarEventItem, fastCheckout: boolean) => {
    if (!user) {
      router.push('/login');
      return;
    }

    setBusyId(item.id);
    setMessage(null);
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
      if (fastCheckout) {
        router.push('/checkout');
      } else {
        setMessage('Item rilis ditambahkan ke tas belanja.');
      }
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Gagal memproses permintaan.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  if (!event) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6 text-sm text-neutral-600">
        {message || 'Rilis tidak tersedia.'}
      </div>
    );
  }

  // Finished releases stay reachable by direct link but must not look
  // "about to open": once end_at passes, say so plainly.
  const isFinished = new Date(event.end_at).getTime() <= (serverTime ? new Date(serverTime).getTime() : Date.now());

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-neutral-200 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-600">
            <span className={`h-2 w-2 rounded-full ${event.is_live_now ? 'animate-pulse bg-red-600' : 'bg-neutral-400'}`} />
            {event.is_live_now ? 'Sedang berlangsung' : isFinished ? 'Sudah berakhir' : 'Segera dibuka'}
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-neutral-950 md:text-4xl">{event.title}</h1>
          <p className="mt-1 text-sm text-neutral-600">{event.description}</p>
          {event.checkout_mode === 'approval' && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-500" aria-hidden="true" />
              Persetujuan Admin — checkout masuk antrean, bayar setelah disetujui
            </span>
          )}
        </div>

        <div className="flex flex-col items-start gap-2.5 md:items-end">
          {isFinished ? (
            <span className="text-sm font-semibold text-neutral-500">Rilis telah berakhir</span>
          ) : (
            <CountdownTimer
              targetIso={event.is_live_now ? event.end_at : event.start_at}
              serverTimeIso={serverTime}
              label={event.is_live_now ? 'Berakhir dalam' : 'Dibuka dalam'}
              onExpire={loadEvent}
              size="lg"
            />
          )}
          <button
            type="button"
            onClick={loadEvent}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-950"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Perbarui Stok
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-md border border-neutral-300 bg-white px-4 py-3 text-sm text-neutral-900">{message}</div>
      )}

      {event.items.length === 0 && (
        <div className="rounded-md border border-neutral-200 bg-white p-12 text-center text-sm text-neutral-500">
          Belum ada item pada rilis ini.
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {event.items.map((item) => {
          const soldOut = item.remaining_stock <= 0;
          const canBuy = Boolean(event.is_live_now) && !soldOut;

          return (
            <div key={item.id} className="rounded-md border border-neutral-200 bg-white p-4 space-y-4">
              <div className="relative aspect-[4/3] overflow-hidden rounded bg-neutral-100">
                <ProductImage
                  src={item.product_variant.product.thumbnail_url}
                  alt={item.product_variant.product.name}
                  sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                />
              </div>
              <div>
                <h2 className="font-semibold text-neutral-950">{item.product_variant.product.name}</h2>
                <p className="text-xs text-neutral-500">
                  {item.product_variant.name} • Maks {item.max_qty_per_user} pcs/akun
                </p>
                <div className="mt-2.5 flex items-baseline gap-2.5 tabular-nums">
                  <span className="text-lg font-bold text-neutral-950">{formatRupiah(item.war_price)}</span>
                  {item.product_variant.regular_price && (
                    <span className="text-xs text-neutral-400 line-through">
                      {formatRupiah(item.product_variant.regular_price)}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-neutral-600">
                  Sisa stok: <strong className="text-neutral-950">{item.remaining_stock}</strong> / {item.allocated_stock}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!canBuy || busyId === item.id}
                  onClick={() => handleAction(item, false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded border border-neutral-300 bg-white py-2.5 text-xs font-medium text-neutral-900 hover:border-neutral-950 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> Tas
                </button>
                <button
                  type="button"
                  disabled={!canBuy || busyId === item.id}
                  onClick={() => handleAction(item, true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded bg-neutral-950 py-2.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
                >
                  {event.is_live_now && !soldOut && <Zap className="h-3.5 w-3.5" />}
                  {isFinished
                    ? 'Sudah Berakhir'
                    : !event.is_live_now
                    ? 'Belum Dibuka'
                    : soldOut
                    ? 'Habis'
                    : event.checkout_mode === 'approval'
                    ? 'Ikut Antrean War'
                    : 'Beli Langsung'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
