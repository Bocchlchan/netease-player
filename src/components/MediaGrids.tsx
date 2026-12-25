import type { ReactNode } from 'react'
import { Play } from '../icons'
import {
  normalizeImgUrl,
  type Album,
  type Artist,
  type DjRadio,
  type MvItem,
  type PlaylistSummary,
} from '../api/netease'
import { getDprCoverSize } from '../core/dpr'
import { SmoothImage } from './SmoothImage'

interface MediaCardProps {
  coverUrl: string
  title: string
  subtitle?: string
  twoLineTitle?: boolean
  animationDelayMs?: number
  onClick: () => void
}

function MediaCard({
  coverUrl,
  title,
  subtitle,
  twoLineTitle,
  animationDelayMs,
  onClick,
}: MediaCardProps) {
  return (
    <div
      onClick={onClick}
      className={`group cursor-pointer am-card ${animationDelayMs !== undefined ? 'am-grid-item-enter' : ''}`}
      style={animationDelayMs !== undefined ? { animationDelay: `${animationDelayMs}ms` } : undefined}
    >
      <div className="relative aspect-square rounded-xl overflow-hidden bg-[var(--am-bg-surface)] mb-2.5 ring-1 ring-[var(--am-border)] shadow-[var(--am-shadow-card)] transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        <SmoothImage
          src={coverUrl}
          alt={title}
          wrapperClassName="w-full h-full"
          className="w-full h-full object-cover transition duration-300 group-hover:brightness-105"
        />
        <div className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/60 flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200">
          <Play className="w-3.5 h-3.5 text-white fill-current ml-0.5" />
        </div>
      </div>
      <p
        className={`text-[13px] font-medium text-[var(--am-text-primary)] tracking-[-0.01em] ${
          twoLineTitle ? 'line-clamp-2 leading-[1.35]' : 'truncate'
        }`}
      >
        {title}
      </p>
      {subtitle && <p className="text-[12px] text-[var(--am-text-muted)] truncate mt-0.5">{subtitle}</p>}
    </div>
  )
}

export function PlaylistGrid({
  items,
  onSelect,
}: {
  items: PlaylistSummary[]
  onSelect: (id: number) => void
}) {
  const coverSize = getDprCoverSize(196)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(clamp(136px,13vw,196px),1fr))] gap-4 lg:gap-5">
      {items.map((pl) => (
        <MediaCard
          key={pl.id}
          coverUrl={normalizeImgUrl(pl.picUrl ?? pl.coverImgUrl, coverSize)}
          title={pl.name}
          subtitle={pl.updateFrequency ?? pl.creator?.nickname}
          twoLineTitle
          onClick={() => onSelect(pl.id)}
        />
      ))}
    </div>
  )
}

export function AlbumGrid({
  items,
  onSelect,
  stagger = false,
  trailing,
}: {
  items: Album[]
  onSelect: (id: number) => void
  stagger?: boolean
  trailing?: ReactNode
}) {
  const coverSize = getDprCoverSize(196)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(clamp(136px,13vw,196px),1fr))] gap-4 lg:gap-5">
      {items.map((al, index) => (
        <MediaCard
          key={al.id}
          coverUrl={normalizeImgUrl(al.picUrl, coverSize)}
          title={al.name}
          subtitle={al.artist?.name ?? al.artists?.map((a) => a.name).join(' / ')}
          animationDelayMs={stagger ? Math.min(index, 14) * 32 : undefined}
          onClick={() => onSelect(al.id)}
        />
      ))}
      {trailing}
    </div>
  )
}

export function RadioGrid({
  items,
  onSelect,
}: {
  items: DjRadio[]
  onSelect: (radio: DjRadio) => void
}) {
  const coverSize = getDprCoverSize(196)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(clamp(136px,13vw,196px),1fr))] gap-4 lg:gap-5">
      {items.map((radio) => (
        <MediaCard
          key={radio.id}
          coverUrl={normalizeImgUrl(radio.picUrl, coverSize)}
          title={radio.name}
          subtitle={radio.dj?.nickname ?? `${radio.programCount ?? 0} 个声音`}
          twoLineTitle
          onClick={() => onSelect(radio)}
        />
      ))}
    </div>
  )
}

export function ArtistGrid({
  items,
  onSelect,
}: {
  items: Artist[]
  onSelect: (id: number) => void
}) {
  const avatarSize = getDprCoverSize(160)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(clamp(112px,10.5vw,160px),1fr))] gap-4 lg:gap-5">
      {items.map((ar) => (
        <div
          key={ar.id}
          onClick={() => onSelect(ar.id)}
          className="group cursor-pointer text-center am-card"
        >
          <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2.5 ring-1 ring-[var(--am-border)] shadow-[var(--am-shadow-card)] mx-auto">
            <SmoothImage
              src={normalizeImgUrl(ar.img1v1Url ?? ar.picUrl, avatarSize)}
              alt={ar.name}
              wrapperClassName="w-full h-full rounded-full"
              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
            />
          </div>
          <p className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
            {ar.name}
          </p>
        </div>
      ))}
    </div>
  )
}

export function MvGrid({
  items,
  onSelect,
}: {
  items: MvItem[]
  onSelect: (mvId: number) => void
}) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-[var(--am-text-faint)] py-14 text-center rounded-xl border border-dashed border-[var(--am-border)]">
        暂无 MV 内容
      </p>
    )
  }
  const mvCoverSize = getDprCoverSize(320, 180)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(clamp(220px,22vw,320px),1fr))] gap-4 lg:gap-5">
      {items.map((mv) => {
        const cover = normalizeImgUrl(mv.cover ?? mv.imgurl16v9 ?? mv.imgurl, mvCoverSize)
        return (
          <div
            key={mv.id}
            onClick={() => onSelect(mv.id)}
            className="group cursor-pointer text-left"
          >
            <div className="relative aspect-video rounded-xl overflow-hidden bg-[var(--am-bg-surface)] ring-1 ring-[var(--am-border)] mb-2">
              {cover && (
                <SmoothImage
                  src={cover}
                  alt={mv.name}
                  thumbSize={320}
                  wrapperClassName="w-full h-full"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              )}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition flex items-center justify-center">
                <span className="w-10 h-10 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition shadow-lg">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </div>
              {mv.playCount !== undefined && (
                <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/55 text-[10px] text-white tabular-nums">
                  {mv.playCount >= 10000 ? `${(mv.playCount / 10000).toFixed(1)}万` : mv.playCount}
                </span>
              )}
            </div>
            <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
              {mv.name}
            </div>
            <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
              {mv.artistName ?? mv.artists?.map((a) => a.name).join(' / ') ?? ''}
            </div>
          </div>
        )
      })}
    </div>
  )
}
