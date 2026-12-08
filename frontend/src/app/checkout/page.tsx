'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, Building2, Check, CreditCard, Landmark, MapPin, Plus, QrCode, ShieldCheck, TicketPercent, Truck, Wallet, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { enabledPaymentMethods, type CheckoutPaymentMethod } from '@/lib/manualPayment';
import { computeStoreCreditPreview, normalizeWalletResponse } from '@/lib/refund';
import { captchaErrorMessage, turnstileSiteKey } from '@/lib/turnstile';
import { TurnstileWidget, type TurnstileWidgetHandle } from '@/components/TurnstileWidget';
import { PhoneVerification } from '@/components/PhoneVerification';
import { useAuth } from '@/context/AuthContext';
import type { CouponPreview, Order, PaymentMethod, PaymentMethodsResponse, ShippingOption, UserAddress } from '@/types/api';

const VA_BANKS = [
  { code: 'bca', label: 'BCA Virtual Account' },
  { code: 'bni', label: 'BNI Virtual Account' },
  { code: 'bri', label: 'BRI Virtual Account' },
  { code: 'mandiri', label: 'Mandiri Bill Payment' },
  { code: 'permata', label: 'Permata Virtual Account' },
];

export default function CheckoutPage() {
  const { user, cart, refreshCart, isLoading } = useAuth();
  const router = useRouter();

  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [showNewAddress, setShowNewAddress] = useState(false);

  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([]);
  const [selectedCourier, setSelectedCourier] = useState<ShippingOption | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('qris');
  const [bankCode, setBankCode] = useState<string>('bca');
  // Metode bayar aktif dari GET /payment-methods (publik). Bila gagal
  // dimuat, checkout jatuh ke metode lama (QRIS/VA/COD) agar tidak lumpuh.
  const [paymentMethodsInfo, setPaymentMethodsInfo] = useState<PaymentMethodsResponse | null>(null);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsLoadFailed, setMethodsLoadFailed] = useState(false);
  const [notes, setNotes] = useState('');
  // Kupon: nominal diskon selalu dari respons server (/coupons/preview),
  // tidak pernah dihitung di frontend. Kode terpakai dikirim ulang saat
  // checkout dan divalidasi + dikonsumsi server di dalam transaksi.
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponPreview | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  // Saldo toko: saldo berasal dari server (GET /wallet). Opsi pemakaian hanya
  // tampil bila saldo > 0; nominal terpakai dihitung server saat checkout,
  // total akhir yang mengikat tetap total_amount pesanan dari server.
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [useStoreCredit, setUseStoreCredit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Gerbang verifikasi nomor HP untuk item war: muncul inline hanya bila
  // backend menolak checkout dengan PHONE_NOT_VERIFIED (setting toko aktif
  // dan nomor HP user belum terverifikasi). 'verified' = langkah selesai,
  // user menekan tombol checkout lagi untuk melanjutkan.
  const [phoneGate, setPhoneGate] = useState<'hidden' | 'required' | 'verified'>('hidden');
  // Satu kunci idempotensi per sesi checkout: percobaan ulang setelah kegagalan
  // jaringan memakai kunci yang sama sehingga server tidak membuat order dobel.
  const idempotencyKeyRef = useRef<string | null>(null);

  // Anti-bot Turnstile: hanya aktif bila NEXT_PUBLIC_TURNSTILE_SITE_KEY
  // diatur. Token sekali pakai — setelah terkirim ke server (sukses/gagal)
  // widget di-reset agar percobaan berikutnya memakai token baru.
  const siteKey = turnstileSiteKey();
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileWidgetError, setTurnstileWidgetError] = useState(false);
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken(null);
    turnstileRef.current?.reset();
  }, []);

  const [newAddress, setNewAddress] = useState({
    label: 'Rumah',
    recipient_name: '',
    phone: '',
    province: 'DKI Jakarta',
    city: 'Jakarta Selatan',
    district: 'Kebayoran Baru',
    postal_code: '12110',
    full_address: '',
  });

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiFetch<UserAddress[]>('/addresses');
      setAddresses(res.data);
      if (res.data.length > 0) {
        const def = res.data.find((a) => a.is_default) || res.data[0];
        setSelectedAddressId(def.id);
      } else {
        setShowNewAddress(true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat alamat pengiriman.');
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      loadAddresses();
    }
  }, [user, isLoading, router, loadAddresses]);

  // Saldo toko dimuat sekali; kegagalan memuat hanya menyembunyikan opsi
  // pemakaian saldo, tidak menghalangi checkout.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    apiFetch<unknown>('/wallet?per_page=5')
      .then((res) => {
        if (cancelled) return;
        setWalletBalance(normalizeWalletResponse(res.data, res.meta.pagination ?? null).wallet.balance);
      })
      .catch(() => {
        if (!cancelled) setWalletBalance(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Metode pembayaran aktif dimuat sekali saat halaman dibuka.
  useEffect(() => {
    let cancelled = false;
    apiFetch<PaymentMethodsResponse>('/payment-methods')
      .then((res) => {
        if (cancelled) return;
        setPaymentMethodsInfo(res.data);
      })
      .catch(() => {
        if (!cancelled) setMethodsLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setMethodsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Metode terpilih yang ternyata nonaktif dipindah ke metode aktif pertama.
  useEffect(() => {
    if (methodsLoading || methodsLoadFailed) return;
    const enabled = enabledPaymentMethods(paymentMethodsInfo?.methods);
    if (enabled.length > 0 && !enabled.includes(paymentMethod as CheckoutPaymentMethod)) {
      setPaymentMethod(enabled[0]);
    }
  }, [methodsLoading, methodsLoadFailed, paymentMethodsInfo, paymentMethod]);

  useEffect(() => {
    if (!selectedAddressId || !cart || cart.items.length === 0) return;

    // Alamat berubah: kurir dari alamat sebelumnya tidak berlaku lagi sampai tarif baru tiba.
    let cancelled = false;
    setShippingLoading(true);
    setSelectedCourier(null);
    setShippingOptions([]);

    apiFetch<{ options: ShippingOption[] }>('/shipping/rates', {
      method: 'POST',
      body: JSON.stringify({ address_id: selectedAddressId }),
    })
      .then((res) => {
        // Respons untuk alamat lama yang tiba belakangan tidak boleh menimpa pilihan terbaru.
        if (cancelled) return;
        setShippingOptions(res.data.options);
        if (res.data.options.length > 0) {
          setSelectedCourier(res.data.options[0]);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Gagal menghitung ongkir.');
      })
      .finally(() => {
        if (!cancelled) setShippingLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAddressId, cart]);

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAddress) return;
    setSavingAddress(true);
    setError(null);
    try {
      const res = await apiFetch<UserAddress>('/addresses', {
        method: 'POST',
        body: JSON.stringify({ ...newAddress, is_default: true }),
      });
      await loadAddresses();
      setSelectedAddressId(res.data.id);
      setShowNewAddress(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan alamat.');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim();
    if (!code || couponLoading) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await apiFetch<CouponPreview>('/coupons/preview', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setAppliedCoupon(res.data);
      setCouponInput(res.data.code);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof ApiError ? err.message : 'Kode kupon tidak dapat dipakai.');
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
  };

  // Isi keranjang berubah setelah kupon diterapkan: angka preview lama
  // tidak berlaku lagi, minta terapkan ulang agar diskon tetap dari server.
  useEffect(() => {
    if (appliedCoupon && cart && cart.subtotal !== appliedCoupon.subtotal) {
      setAppliedCoupon(null);
      setCouponError('Isi tas berubah. Terapkan kembali kode kupon untuk menghitung diskon terbaru.');
    }
  }, [cart, appliedCoupon]);

  const handleCheckout = async () => {
    // Klik ganda / Enter beruntun tidak boleh mengirim checkout dua kali;
    // kunci idempotensi adalah lapis kedua, ini lapis pertamanya.
    if (submitting) return;
    if (!selectedAddressId || !selectedCourier) {
      setError('Pilih alamat dan layanan pengiriman terlebih dahulu.');
      return;
    }
    if (methodsLoading) {
      setError('Metode pembayaran sedang dimuat. Tunggu sebentar lalu coba lagi.');
      return;
    }
    if (!methodsLoadFailed && enabledPaymentMethods(paymentMethodsInfo?.methods).length === 0) {
      setError('Belum ada metode pembayaran yang aktif. Hubungi admin toko untuk bantuan.');
      return;
    }
    if (siteKey && !turnstileToken) {
      setError(
        turnstileWidgetError
          ? 'Verifikasi keamanan gagal dimuat. Muat ulang halaman lalu coba lagi.'
          : 'Selesaikan verifikasi keamanan terlebih dahulu.',
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;
    }
    const idempotencyKey = idempotencyKeyRef.current;

    try {
      const res = await apiFetch<Order>('/checkout', {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          address_id: selectedAddressId,
          payment_method: paymentMethod,
          bank_code: paymentMethod === 'va' ? bankCode : null,
          courier_code: selectedCourier.courier_code,
          courier_service: selectedCourier.courier_service,
          notes: notes || null,
          ...(appliedCoupon ? { coupon_code: appliedCoupon.code } : {}),
          ...(useStoreCredit ? { use_store_credit: true } : {}),
          ...(siteKey ? { turnstile_token: turnstileToken } : {}),
        }),
      });
      await refreshCart();
      router.push(`/orders/${res.data.order_number}`);
    } catch (err) {
      // Token Turnstile sudah terpakai di server (sekali pakai) — minta
      // token baru untuk percobaan berikutnya apa pun penyebab gagalnya.
      if (siteKey) resetTurnstile();
      // Kunci dipertahankan hanya bila hasil checkout belum pasti
      // (jaringan/timeout) atau server masih memprosesnya. Kegagalan
      // pasti berarti percobaan berikutnya adalah niat checkout baru,
      // apalagi bila pengguna mengubah alamat/metode/kupon.
      const keepIdempotencyKey = err instanceof ApiError
        && ['NETWORK_ERROR', 'TIMEOUT', 'CHECKOUT_IN_PROGRESS', 'IDEMPOTENCY_IN_PROGRESS'].includes(err.errorCode);
      if (!keepIdempotencyKey) {
        idempotencyKeyRef.current = null;
      }
      if (err instanceof ApiError && err.errorCode === 'PHONE_NOT_VERIFIED') {
        // Bukan error mentah: tampilkan langkah verifikasi nomor HP inline.
        setError(null);
        setPhoneGate('required');
      } else if (err instanceof ApiError) {
        setError(captchaErrorMessage(err.errorCode) ?? err.message);
      } else {
        setError('Checkout gagal diproses.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return <div className="h-48 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  // Sudah login tetapi tas gagal dimuat (mis. jaringan putus): jangan menggantung
  // di skeleton selamanya — beri opsi memuat ulang.
  if (user && !cart) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-8 text-center">
        <p className="text-sm text-red-800">Tas belanja gagal dimuat. Periksa koneksi lalu coba lagi.</p>
        <button
          type="button"
          onClick={() => refreshCart()}
          className="mt-4 rounded bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
        >
          Muat Ulang Tas
        </button>
      </div>
    );
  }

  if (!cart) {
    return <div className="h-48 animate-pulse rounded-md bg-neutral-200/70" />;
  }

  if (cart.items.length === 0) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-8 text-center">
        <p className="text-sm text-neutral-500">Tas belanja Anda kosong. Pilih produk terlebih dahulu.</p>
      </div>
    );
  }

  const shippingCost = selectedCourier?.cost ?? 0;
  const subtotal = cart.subtotal;
  // Diskon + subtotal baru dari server; biaya layanan mengikuti basis
  // server (subtotal setelah diskon + ongkir). Total akhir yang mengikat
  // tetap total_amount dari order yang dibuat server.
  const discountAmount = appliedCoupon?.discount_amount ?? 0;
  const discountedSubtotal = appliedCoupon?.new_subtotal ?? subtotal;
  const estimatedFee =
    paymentMethod === 'qris'
      ? Math.round((discountedSubtotal + shippingCost) * 0.007)
      : paymentMethod === 'va'
      ? 4500
      : 0;
  const grandTotal = discountedSubtotal + shippingCost + estimatedFee;
  // Preview saldo toko dari saldo server; sisa tagihan di bawah adalah
  // estimasi tampilan — nominal final dipotong server saat checkout.
  const storeCreditPreview = computeStoreCreditPreview(walletBalance ?? 0, grandTotal);
  const payableTotal = useStoreCredit ? storeCreditPreview.remaining : grandTotal;
  // Rilis mode persetujuan admin: checkout masuk antrean, bukan langsung bayar.
  const isApprovalCheckout = cart.items.some((it) => it.war_event?.checkout_mode === 'approval');
  const codAllowedByCart = !cart.has_war_items || cart.war_allows_cod;
  const codDisabledReason = user?.is_cod_blocked
    ? 'Akun Anda dibatasi dari metode COD.'
    : !codAllowedByCart
    ? 'Rilis terbatas ini tidak mendukung metode COD.'
    : selectedCourier && !selectedCourier.supports_cod
    ? 'Layanan kurir yang dipilih tidak mendukung COD.'
    : null;
  // Metode yang dirender: dari server bila berhasil dimuat, metode lama
  // (QRIS/VA/COD) sebagai fallback bila endpoint gagal dijangkau.
  const FALLBACK_METHODS: CheckoutPaymentMethod[] = ['qris', 'va', 'cod'];
  const activeMethods = methodsLoadFailed
    ? FALLBACK_METHODS
    : enabledPaymentMethods(paymentMethodsInfo?.methods);
  const noActiveMethods = !methodsLoading && !methodsLoadFailed && activeMethods.length === 0;

  return (
    <div className="space-y-6">
      <div className="border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Checkout</h1>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {isApprovalCheckout && (
        <div className="rounded border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <strong>Rilis Persetujuan Admin:</strong> setelah checkout, pesanan Anda masuk antrean persetujuan.
          Anda belum perlu membayar sekarang — instruksi pembayaran sesuai metode yang Anda pilih dan batas
          waktu bayar baru muncul setelah admin menyetujui pesanan Anda.
        </div>
      )}

      {phoneGate !== 'hidden' && cart.has_war_items && (
        <section className="rounded-md border border-amber-300 bg-amber-50 p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <ShieldCheck className="h-4 w-4" /> Verifikasi Nomor HP Diperlukan
          </h2>
          <p className="text-sm text-amber-900">
            Rilis terbatas ini mewajibkan nomor HP terverifikasi sebelum checkout. Selesaikan verifikasi di bawah ini,
            lalu lanjutkan checkout Anda — isi tas dan pilihan Anda tidak berubah.
          </p>
          <div className="rounded border border-amber-200 bg-white p-4">
            <PhoneVerification
              phone={user?.phone ?? null}
              onVerified={() => setPhoneGate('verified')}
            />
          </div>
          {phoneGate === 'verified' && (
            <p className="text-sm font-medium text-amber-900">
              Nomor HP terverifikasi. Tekan tombol {isApprovalCheckout ? 'Masuk Antrean Persetujuan' : 'Buat Pesanan'} untuk melanjutkan checkout.
            </p>
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {/* 1. Alamat */}
          <section className="rounded-md border border-neutral-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                <MapPin className="h-4 w-4" /> 1. Alamat Pengiriman
              </h2>
              <button
                type="button"
                onClick={() => setShowNewAddress((s) => !s)}
                className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 underline hover:text-neutral-950"
              >
                {!showNewAddress && <Plus className="h-3.5 w-3.5" />}
                {showNewAddress ? 'Batal' : 'Tambah Alamat'}
              </button>
            </div>

            {addresses.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => setSelectedAddressId(addr.id)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      selectedAddressId === addr.id
                        ? 'border-neutral-950 bg-stone-50'
                        : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-neutral-500">{addr.label}</span>
                      {selectedAddressId === addr.id && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-neutral-950">
                          <Check className="h-3 w-3" /> Dipilih
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-neutral-950">{addr.recipient_name}</div>
                    <div className="text-xs text-neutral-500">{addr.phone}</div>
                    <div className="mt-1 text-xs text-neutral-600">
                      {addr.full_address}, {addr.district}, {addr.city}, {addr.province} {addr.postal_code}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {showNewAddress && (
              <form onSubmit={handleSaveAddress} className="grid gap-3 rounded-xl border border-neutral-200 bg-stone-50 p-4 sm:grid-cols-2">
                <input
                  required
                  placeholder="Label (Rumah/Kantor)"
                  aria-label="Label alamat"
                  value={newAddress.label}
                  onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Nama Penerima"
                  aria-label="Nama penerima"
                  value={newAddress.recipient_name}
                  onChange={(e) => setNewAddress({ ...newAddress, recipient_name: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="No. Telepon / WA"
                  aria-label="Nomor telepon penerima"
                  value={newAddress.phone}
                  onChange={(e) => setNewAddress({ ...newAddress, phone: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Provinsi"
                  aria-label="Provinsi"
                  value={newAddress.province}
                  onChange={(e) => setNewAddress({ ...newAddress, province: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Kota/Kabupaten"
                  aria-label="Kota atau kabupaten"
                  value={newAddress.city}
                  onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Kecamatan"
                  aria-label="Kecamatan"
                  value={newAddress.district}
                  onChange={(e) => setNewAddress({ ...newAddress, district: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Kode Pos"
                  aria-label="Kode pos"
                  value={newAddress.postal_code}
                  onChange={(e) => setNewAddress({ ...newAddress, postal_code: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
                />
                <input
                  required
                  placeholder="Alamat Lengkap (Jalan, No, RT/RW)"
                  aria-label="Alamat lengkap"
                  value={newAddress.full_address}
                  onChange={(e) => setNewAddress({ ...newAddress, full_address: e.target.value })}
                  className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950 sm:col-span-2"
                />
                <button
                  type="submit"
                  disabled={savingAddress}
                  className="rounded bg-neutral-950 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 sm:col-span-2"
                >
                  {savingAddress ? 'Menyimpan...' : 'Simpan Alamat Baru'}
                </button>
              </form>
            )}
          </section>

          {/* 2. Kurir */}
          <section className="rounded-md border border-neutral-200 bg-white p-5 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
              <Truck className="h-4 w-4" /> 2. Kurir Pengiriman
            </h2>
            {shippingLoading && (
              <p className="text-xs text-neutral-500">Menghitung ongkos kirim untuk alamat terpilih...</p>
            )}
            {!shippingLoading && selectedAddressId && shippingOptions.length === 0 && (
              <p className="text-xs text-neutral-500">Belum ada layanan kurir tersedia untuk alamat ini.</p>
            )}
            <div className="grid gap-2.5 sm:grid-cols-2">
              {shippingOptions.map((opt) => {
                const active =
                  selectedCourier?.courier_code === opt.courier_code &&
                  selectedCourier?.courier_service === opt.courier_service;
                return (
                  <button
                    key={`${opt.courier_code}-${opt.courier_service}`}
                    type="button"
                    onClick={() => setSelectedCourier(opt)}
                    className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                      active ? 'border-neutral-950 bg-stone-50' : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium text-neutral-950">{opt.label}</div>
                      <div className="text-xs text-neutral-500">
                        {opt.supports_cod ? 'Mendukung COD' : 'Non-COD'}
                      </div>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-neutral-950">{formatRupiah(opt.cost)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Metode Bayar */}
          <section className="rounded-md border border-neutral-200 bg-white p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
              <CreditCard className="h-4 w-4" /> 3. Metode Pembayaran
            </h2>
            {methodsLoading ? (
              <p className="text-xs text-neutral-500">Memuat metode pembayaran...</p>
            ) : noActiveMethods ? (
              <div className="rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Belum ada metode pembayaran yang aktif. Checkout belum bisa dilanjutkan — hubungi admin toko
                untuk bantuan.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {activeMethods.includes('qris') && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('qris')}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      paymentMethod === 'qris' ? 'border-neutral-950 bg-stone-50' : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <QrCode className="h-5 w-5 text-neutral-950" />
                    <div className="mt-2 text-sm font-semibold text-neutral-950">QRIS Instant</div>
                    <div className="mt-1 text-xs text-neutral-500">Scan e-wallet / m-banking</div>
                  </button>
                )}

                {activeMethods.includes('va') && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('va')}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      paymentMethod === 'va' ? 'border-neutral-950 bg-stone-50' : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <Building2 className="h-5 w-5 text-neutral-950" />
                    <div className="mt-2 text-sm font-semibold text-neutral-950">Virtual Account</div>
                    <div className="mt-1 text-xs text-neutral-500">BCA, BNI, BRI, Mandiri, Permata</div>
                  </button>
                )}

                {activeMethods.includes('manual_transfer') && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('manual_transfer')}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      paymentMethod === 'manual_transfer' ? 'border-neutral-950 bg-stone-50' : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <Landmark className="h-5 w-5 text-neutral-950" />
                    <div className="mt-2 text-sm font-semibold text-neutral-950">Transfer Manual</div>
                    <div className="mt-1 text-xs text-neutral-500">
                      Transfer ke rekening toko, lalu upload bukti pembayaran
                    </div>
                  </button>
                )}

                {activeMethods.includes('cod') && (
                  <button
                    type="button"
                    disabled={Boolean(codDisabledReason)}
                    onClick={() => setPaymentMethod('cod')}
                    className={`rounded-xl border p-4 text-left transition-colors disabled:opacity-40 ${
                      paymentMethod === 'cod' ? 'border-neutral-950 bg-stone-50' : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <Banknote className="h-5 w-5 text-neutral-950" />
                    <div className="mt-2 text-sm font-semibold text-neutral-950">Bayar di Tempat (COD)</div>
                    <div className="mt-1 text-xs text-neutral-500">
                      {codDisabledReason ? codDisabledReason : 'Bayar tunai ke kurir'}
                    </div>
                  </button>
                )}
              </div>
            )}

            {paymentMethod === 'va' && (
              <div className="space-y-2 rounded border border-neutral-200 bg-stone-50 p-4">
                <label className="text-xs font-medium text-neutral-600">Pilih Bank Virtual Account:</label>
                <div className="flex flex-wrap gap-2">
                  {VA_BANKS.map((b) => (
                    <button
                      key={b.code}
                      type="button"
                      onClick={() => setBankCode(b.code)}
                      className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                        bankCode === b.code
                          ? 'border-neutral-950 bg-neutral-950 text-white'
                          : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-900'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {codDisabledReason && (
              <div className="rounded border border-neutral-200 bg-stone-50 px-3 py-2 text-xs text-neutral-600">
                Catatan COD: {codDisabledReason}
              </div>
            )}

            <textarea
              rows={2}
              placeholder="Catatan pengiriman untuk penjual (opsional)"
                  aria-label="Catatan pengiriman untuk penjual"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950"
            />
          </section>
        </div>

        {/* Summary */}
        <div className="h-fit min-w-0 rounded-md border border-neutral-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-neutral-900">Ringkasan Pesanan</h2>
          <div className="space-y-2 border-b border-neutral-200 pb-3 text-xs text-neutral-600">
            {cart.items.map((it) => (
              <div key={it.id} className="flex justify-between">
                <span className="min-w-0 truncate pr-2">
                  {it.product.name} ({it.variant.name}) × {it.qty}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-neutral-950">{formatRupiah(it.line_total)}</span>
              </div>
            ))}
          </div>

          <div className="space-y-2 border-b border-neutral-200 pb-4">
            <label htmlFor="coupon-code" className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
              <TicketPercent className="h-3.5 w-3.5" /> Kode Kupon
            </label>
            {appliedCoupon ? (
              <div className="flex items-center justify-between gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2">
                <span className="text-xs font-medium text-emerald-900">
                  <span className="font-mono font-semibold">{appliedCoupon.code}</span> terpakai — hemat{' '}
                  {formatRupiah(appliedCoupon.discount_amount)}
                </span>
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-800 underline hover:text-emerald-950"
                >
                  <X className="h-3 w-3" /> Hapus
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  id="coupon-code"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyCoupon();
                    }
                  }}
                  placeholder="Mis. HEMAT10"
                  aria-label="Kode kupon"
                  maxLength={50}
                  className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 font-mono text-sm uppercase text-neutral-950"
                />
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  disabled={couponLoading || !couponInput.trim()}
                  className="shrink-0 rounded border border-neutral-950 bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-40"
                >
                  {couponLoading ? 'Memeriksa...' : 'Pakai'}
                </button>
              </div>
            )}
            {couponError && <p className="text-xs font-medium text-red-700">{couponError}</p>}
          </div>

          {walletBalance !== null && walletBalance > 0 && (
            <div className="space-y-2 border-b border-neutral-200 pb-4">
              <label className="flex cursor-pointer items-center justify-between gap-3" htmlFor="use-store-credit">
                <span className="flex items-center gap-2 text-xs font-semibold text-neutral-700">
                  <input
                    id="use-store-credit"
                    type="checkbox"
                    checked={useStoreCredit}
                    onChange={(e) => setUseStoreCredit(e.target.checked)}
                    className="h-4 w-4 rounded border-neutral-300 accent-neutral-950"
                  />
                  <Wallet className="h-3.5 w-3.5" /> Pakai Saldo Toko
                </span>
                <span className="text-xs tabular-nums text-neutral-500">
                  Saldo: <span className="font-semibold text-neutral-900">{formatRupiah(walletBalance)}</span>
                </span>
              </label>
              {useStoreCredit && (
                <p className="text-xs tabular-nums text-neutral-600">
                  Saldo dipakai:{' '}
                  <span className="font-semibold text-emerald-700">{formatRupiah(storeCreditPreview.applied)}</span>
                  {storeCreditPreview.fullyCovered ? (
                    <> — seluruh tagihan tertutup saldo toko.</>
                  ) : (
                    <>
                      {' '}• Sisa dibayar via metode terpilih:{' '}
                      <span className="font-semibold text-neutral-950">{formatRupiah(storeCreditPreview.remaining)}</span>
                    </>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2 text-sm tabular-nums">
            <div className="flex justify-between text-neutral-500">
              <span>Subtotal Produk</span>
              <span className="text-neutral-950">{formatRupiah(subtotal)}</span>
            </div>
            {appliedCoupon && (
              <div className="flex justify-between text-emerald-700">
                <span>
                  Diskon <span className="font-mono">({appliedCoupon.code})</span>
                </span>
                <span>-{formatRupiah(discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-neutral-500">
              <span>Ongkos Kirim</span>
              <span className="text-neutral-950">{formatRupiah(shippingCost)}</span>
            </div>
            <div className="flex justify-between text-neutral-500">
              <span>Biaya Layanan</span>
              <span className="text-neutral-950">{formatRupiah(estimatedFee)}</span>
            </div>
            {useStoreCredit && storeCreditPreview.applied > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Saldo Toko Dipakai</span>
                <span>-{formatRupiah(storeCreditPreview.applied)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-200 pt-3 text-base font-bold">
              <span>Total Tagihan</span>
              <span className="text-neutral-950">{formatRupiah(payableTotal)}</span>
            </div>
            {useStoreCredit && storeCreditPreview.fullyCovered && (
              <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                Saldo toko menutup seluruh tagihan — Anda tidak perlu membayar via gateway. Pesanan langsung diproses
                setelah Anda menekan tombol Buat Pesanan.
              </div>
            )}
          </div>

          {siteKey && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-neutral-600">Verifikasi keamanan</p>
              <TurnstileWidget
                ref={turnstileRef}
                siteKey={siteKey}
                onTokenChange={(token) => {
                  setTurnstileToken(token);
                  if (token) setTurnstileWidgetError(false);
                }}
                onError={() => setTurnstileWidgetError(true)}
              />
              {turnstileWidgetError && (
                <p className="text-xs text-red-700">
                  Verifikasi keamanan gagal dimuat. Periksa koneksi atau nonaktifkan pemblokir iklan, lalu muat
                  ulang halaman.
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={submitting || shippingLoading || methodsLoading || noActiveMethods || !selectedAddressId || !selectedCourier}
            onClick={handleCheckout}
            className="w-full rounded bg-neutral-950 py-3.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-40"
          >
            {submitting
              ? 'Memproses Pesanan...'
              : shippingLoading
              ? 'Menghitung Ongkir...'
              : methodsLoading
              ? 'Memuat Metode Pembayaran...'
              : noActiveMethods
              ? 'Belum Ada Metode Pembayaran Aktif'
              : isApprovalCheckout
              ? 'Masuk Antrean Persetujuan'
              : 'Buat Pesanan'}
          </button>
        </div>
      </div>
    </div>
  );
}
