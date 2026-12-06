'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Heart, LogOut, ShoppingBag, User as UserIcon } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useWishlist } from '@/lib/wishlist';
import { NotificationBell } from '@/components/NotificationBell';

export function Navbar() {
  const { user, cart, logout } = useAuth();
  const { count: wishlistCount } = useWishlist();
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  const navLinkClass = (href: string) =>
    `py-2 text-sm transition-colors ${
      pathname === href ? 'font-semibold text-neutral-950' : 'text-neutral-500 hover:text-neutral-950'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex items-center gap-4 lg:gap-8">
          <Link href="/" className="py-2 text-sm sm:text-base font-bold tracking-[0.16em] uppercase text-neutral-950 shrink-0">
            WARDROP
          </Link>

          <nav className="hidden items-center gap-6 lg:flex">
            <Link href="/" className={navLinkClass('/')}>
              Katalog & Rilis
            </Link>
            <Link href="/produk" className={navLinkClass('/produk')}>
              Produk
            </Link>
            {user && (
              <Link href="/orders" className={navLinkClass('/orders')}>
                Pesanan
              </Link>
            )}
            {user && (user.role === 'admin' || user.role === 'owner') && (
              <Link href="/admin" className={navLinkClass('/admin')}>
                Admin
              </Link>
            )}
            {user?.role === 'owner' && (
              <Link href="/owner" className={navLinkClass('/owner')}>
                Owner
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3">
          {user && <NotificationBell />}
          {user && (
            <Link
              href="/wishlist"
              className="inline-flex min-h-9 items-center gap-1.5 sm:gap-2 rounded-md border border-neutral-200 bg-white px-2.5 sm:px-3 py-2 text-xs font-medium text-neutral-800 hover:border-neutral-900 transition-colors"
              aria-label={`Wishlist, ${wishlistCount} produk tersimpan`}
            >
              <Heart className="h-3.5 w-3.5" fill={wishlistCount > 0 ? 'currentColor' : 'none'} />
              <span className="hidden sm:inline">Wishlist</span>
              {wishlistCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-neutral-950 px-1 text-[10px] font-semibold text-white">
                  {wishlistCount}
                </span>
              )}
            </Link>
          )}
          <Link
            href="/cart"
            className="inline-flex min-h-9 items-center gap-1.5 sm:gap-2 rounded-md border border-neutral-200 bg-white px-2.5 sm:px-3 py-2 text-xs font-medium text-neutral-800 hover:border-neutral-900 transition-colors"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>Tas</span>
            {(cart?.item_count ?? 0) > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-neutral-950 px-1 text-[10px] font-semibold text-white">
                {cart?.item_count}
              </span>
            )}
          </Link>

          {user ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                href="/profile"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2.5 sm:px-3 py-2 text-xs font-medium text-neutral-800 hover:border-neutral-900 transition-colors"
              >
                <UserIcon className="h-3.5 w-3.5 text-neutral-500" />
                <span className="hidden sm:inline max-w-[110px] truncate">{user.name}</span>
              </Link>
              <button
                onClick={handleLogout}
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-neutral-200 text-neutral-500 hover:border-neutral-900 hover:text-neutral-950 transition-colors"
                title="Keluar"
                aria-label="Keluar dari akun"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                href="/login"
                className="inline-flex min-h-9 items-center rounded-md px-2.5 sm:px-3 py-2 text-xs font-medium text-neutral-700 hover:text-neutral-950"
              >
                Masuk
              </Link>
              <Link
                href="/register"
                className="inline-flex min-h-9 items-center rounded-md bg-neutral-950 px-3 sm:px-3.5 py-2 text-xs font-medium text-white hover:bg-neutral-800 transition-colors"
              >
                Daftar
              </Link>
            </div>
          )}
        </div>
      </div>

      {user && (
        <div className="flex items-center gap-4 border-t border-neutral-100 bg-stone-50 px-4 py-1.5 text-xs lg:hidden">
          <Link href="/" className={navLinkClass('/')}>
            Rilis
          </Link>
          <Link href="/produk" className={navLinkClass('/produk')}>
            Produk
          </Link>
          <Link href="/orders" className={navLinkClass('/orders')}>
            Pesanan
          </Link>
          <Link href="/wishlist" className={navLinkClass('/wishlist')}>
            Wishlist{wishlistCount > 0 ? ` (${wishlistCount})` : ''}
          </Link>
          {(user.role === 'admin' || user.role === 'owner') && (
            <Link href="/admin" className={navLinkClass('/admin')}>
              Admin
            </Link>
          )}
          {user.role === 'owner' && (
            <Link href="/owner" className={navLinkClass('/owner')}>
              Owner
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
