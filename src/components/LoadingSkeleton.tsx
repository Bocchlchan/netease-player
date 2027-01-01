export function MusicPulseLoader({ label = '加载中...' }: { label?: string }) {
  return (
    <div className="py-24 flex flex-col items-center justify-center gap-4 am-view-enter select-none">
      <div className="relative flex items-end justify-center gap-[5px] h-9 px-3">
        <span
          aria-hidden="true"
          className="absolute -inset-3 rounded-full blur-xl opacity-30 pointer-events-none"
          style={{ background: 'rgba(var(--am-accent-rgb), 0.5)' }}
        />
        <span className="relative w-[3.5px] rounded-full bg-[var(--am-accent)] am-eq-bar-1" />
        <span
          className="relative w-[3.5px] rounded-full bg-[var(--am-accent)] am-eq-bar-3"
          style={{ animationDelay: '-180ms' }}
        />
        <span
          className="relative w-[3.5px] rounded-full bg-[var(--am-accent)] am-eq-bar-2"
          style={{ animationDelay: '-320ms' }}
        />
        <span
          className="relative w-[3.5px] rounded-full bg-[var(--am-accent)] am-eq-bar-1"
          style={{ animationDelay: '-460ms' }}
        />
      </div>
      <span className="text-xs tracking-wide text-[var(--am-text-muted)]">{label}</span>
    </div>
  )
}

export function SongListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-1.5" aria-hidden="true">
      {Array.from({ length: rows }, (_, idx) => (
        <div
          key={idx}
          className="h-[57px] px-3 rounded-lg flex items-center gap-3.5 am-grid-item-enter"
          style={{
            animationDelay: `${idx * 35}ms`,
            opacity: Math.max(0.32, 1 - idx * 0.085),
          }}
        >
          <div className="w-5 h-3 rounded am-shimmer shrink-0" />
          <div className="w-10 h-10 rounded-lg am-shimmer shrink-0 border border-[var(--am-border-subtle)]" />
          <div className="flex-1 min-w-0 space-y-2">
            <div
              className="h-3.5 rounded am-shimmer"
              style={{ width: `${46 + ((idx * 17) % 28)}%` }}
            />
            <div
              className="h-2.5 rounded am-shimmer"
              style={{ width: `${22 + ((idx * 13) % 18)}%` }}
            />
          </div>
          <div className="hidden md:block w-36 h-3 rounded am-shimmer shrink-0" />
          <div className="w-10 h-3 rounded am-shimmer shrink-0" />
        </div>
      ))}
    </div>
  )
}

export function PlaylistSkeleton() {
  return (
    <div className="w-full space-y-7 am-view-enter" aria-label="加载歌单中">
      <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
        <div className="w-44 h-44 rounded-2xl am-shimmer border border-[var(--am-border-subtle)] shrink-0 shadow-[var(--am-shadow-card)]" />
        <div className="flex-1 min-w-0 w-full space-y-3.5 pb-1">
          <div className="h-3 w-20 rounded-full am-shimmer" />
          <div className="h-8 w-3/5 max-w-[340px] rounded-lg am-shimmer" />
          <div className="h-3.5 w-2/5 max-w-[240px] rounded am-shimmer" />
          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <div className="h-9 w-28 rounded-lg am-shimmer" />
            <div className="h-9 w-24 rounded-lg am-shimmer" />
            <div className="h-9 w-9 rounded-lg am-shimmer" />
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="h-px w-full bg-[var(--am-border-subtle)]" />
        <SongListSkeleton rows={8} />
      </div>
    </div>
  )
}
