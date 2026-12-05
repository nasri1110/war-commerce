import { cn } from '@/lib/format';

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-neutral-200/70', className)} aria-hidden="true" />;
}

/** Kerangka loading untuk halaman dashboard: header, kartu ringkasan, lalu baris data. */
export function DashboardSkeleton({ stats = false }: { stats?: boolean }) {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Memuat dashboard">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-6">
        <div className="space-y-2.5">
          <SkeletonBlock className="h-3 w-24 rounded-full" />
          <SkeletonBlock className="h-8 w-56" />
        </div>
        <SkeletonBlock className="h-11 w-72 rounded-xl" />
      </div>
      {stats && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonBlock key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      )}
      <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-premium sm:p-6">
        <div className="space-y-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-10 w-10 rounded-full" />
                <div className="space-y-2">
                  <SkeletonBlock className="h-3.5 w-40" />
                  <SkeletonBlock className="h-3 w-56" />
                </div>
              </div>
              <SkeletonBlock className="h-6 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
