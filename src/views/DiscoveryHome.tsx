import { CalendarHeart, Play, RefreshCw } from 'lucide-react'
import { normalizeImgUrl, type PlaylistSummary } from '../api/netease'
import { PlaylistGrid } from '../components/MediaGrids'
import { SmoothImage } from '../components/SmoothImage'

export function DiscoveryHome({
  playlists,
  isLoggedIn,
  refreshingDiscover,
  onNavigateDaily,
  onRefreshDiscover,
  onOpenPlaylist,
}: {
  playlists: PlaylistSummary[]
  isLoggedIn: boolean
  refreshingDiscover: boolean
  onNavigateDaily: () => void
  onRefreshDiscover: () => void
  onOpenPlaylist: (id: number) => void
}) {
  const heroPlaylists = playlists.slice(0, 2)
  const gridPlaylists = playlists.slice(2)

  return (
    <div className="space-y-8 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[30px] font-semibold tracking-[-0.02em] leading-tight text-[var(--am-text-primary)]">
          推荐
        </h1>
        <div className="flex items-center gap-2">
          {isLoggedIn && (
            <button
              onClick={onNavigateDaily}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] text-xs font-semibold text-[var(--am-accent)] am-press cursor-pointer"
            >
              <CalendarHeart className="w-3.5 h-3.5" />
              每日推荐
            </button>
          )}
          <button
            onClick={onRefreshDiscover}
            disabled={refreshingDiscover}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] disabled:opacity-50 text-xs font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingDiscover ? 'animate-spin' : ''}`} />
            {refreshingDiscover ? '刷新中...' : '换一批'}
          </button>
        </div>
      </div>

      {heroPlaylists.length > 0 && (
        <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,330px),1fr))] gap-6">
          {heroPlaylists.map((pl, i) => {
            const rawHero = pl.picUrl ?? pl.coverImgUrl
            const heroCover = normalizeImgUrl(rawHero, '200y200')
            const heroBackdrop = normalizeImgUrl(rawHero, '100y100')
            return (
              <div
                key={pl.id}
                onClick={() => onOpenPlaylist(pl.id)}
                className="relative rounded-2xl overflow-hidden bg-[var(--am-hero-bg)] border border-[var(--am-border)] p-4 sm:p-5 flex items-center gap-5 cursor-pointer group hover:border-[var(--am-accent)]/40 transition"
              >
                {heroBackdrop && (
                  <div
                    className="absolute inset-0 bg-cover bg-center scale-125 blur-2xl pointer-events-none"
                    style={{
                      backgroundImage: `url(${heroBackdrop})`,
                      opacity: 'var(--am-hero-img-opacity)',
                    }}
                  />
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ backgroundImage: 'var(--am-hero-card-scrim)' }}
                />
                <SmoothImage
                  src={heroCover}
                  alt={pl.name}
                  priority="high"
                  wrapperClassName="relative z-10 size-[clamp(88px,18cqw,128px)] rounded-xl shadow-[var(--am-shadow-card)] ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between self-stretch py-0.5">
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--am-accent)] mb-1">
                      {i === 0 ? '编辑精选' : '本周热门'}
                    </div>
                    <div className="text-[16px] sm:text-[17px] font-semibold text-[var(--am-text-primary)] tracking-[-0.01em] leading-snug line-clamp-2">
                      {pl.name}
                    </div>
                    <p className="text-xs text-[var(--am-text-muted)] truncate mt-1">
                      {pl.creator?.nickname ?? '网易云精选歌单'}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-secondary)] group-hover:text-[var(--am-text-primary)] transition">
                      <span className="w-7 h-7 rounded-full bg-[var(--am-accent)] inline-flex items-center justify-center shadow-sm">
                        <Play className="w-3 h-3 text-[var(--am-accent-fg)] fill-current ml-0.5" />
                      </span>
                      立即收听
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </section>
      )}

      <section>
        <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--am-text-primary)] mb-4">
          精选歌单
        </h2>
        <PlaylistGrid items={gridPlaylists} onSelect={onOpenPlaylist} />
      </section>
    </div>
  )
}
