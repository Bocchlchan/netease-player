import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckSquare, Download, Heart, LocateFixed, MessageSquare, Play, Share2, Square, ThumbsDown, Trash2 } from 'lucide-react'
import {
  getSongArtistList,
  getSongCover,
  getSongDurationMs,
  normalizeImgUrl,
  type Album,
  type Artist,
  type DjRadio,
  type DownloadProgressPayload,
  type MvItem,
  type PlaylistSummary,
  type Song,
} from '../api/netease'
import { scheduleLookaheadPrefetch } from '../core/imageLoader'
import { copyTextWithToast, openActionMenu, type ContextMenuEntry } from '../store/contextMenuStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { SmoothImage } from './SmoothImage'

function formatDurationMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function formatPlayTime(ts: number | undefined, nowMs: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—'
  const ms = ts < 1e11 ? ts * 1000 : ts
  const diff = Math.max(0, nowMs - ms)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`
  const d = new Date(ms)
  if (diff < 86_400_000) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  const nowDate = new Date(nowMs)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  if (d.getFullYear() === nowDate.getFullYear()) {
    return `${month}-${day}`
  }
  return `${d.getFullYear()}-${month}-${day}`
}

interface MediaCardProps {
  coverUrl: string
  title: string
  subtitle?: string
  twoLineTitle?: boolean
  onClick: () => void
}

function MediaCard({ coverUrl, title, subtitle, twoLineTitle, onClick }: MediaCardProps) {
  return (
    <div onClick={onClick} className="group cursor-pointer am-card">
      <div className="relative aspect-square rounded-xl overflow-hidden bg-[var(--am-bg-surface)] mb-2.5 ring-1 ring-[var(--am-border)] shadow-[var(--am-shadow-card)]">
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
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-5">
      {items.map((pl) => (
        <MediaCard
          key={pl.id}
          coverUrl={normalizeImgUrl(pl.picUrl ?? pl.coverImgUrl, '200y200')}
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
}: {
  items: Album[]
  onSelect: (id: number) => void
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-5">
      {items.map((al) => (
        <MediaCard
          key={al.id}
          coverUrl={normalizeImgUrl(al.picUrl, '200y200')}
          title={al.name}
          subtitle={al.artist?.name ?? al.artists?.map((a) => a.name).join(' / ')}
          onClick={() => onSelect(al.id)}
        />
      ))}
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
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-5">
      {items.map((radio) => (
        <MediaCard
          key={radio.id}
          coverUrl={normalizeImgUrl(radio.picUrl, '200y200')}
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
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-5">
      {items.map((ar) => (
        <div
          key={ar.id}
          onClick={() => onSelect(ar.id)}
          className="group cursor-pointer text-center am-card"
        >
          <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2.5 ring-1 ring-[var(--am-border)] shadow-[var(--am-shadow-card)] mx-auto">
            <SmoothImage
              src={normalizeImgUrl(ar.img1v1Url ?? ar.picUrl, '200y200')}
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
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-5">
      {items.map((mv) => {
        const cover = normalizeImgUrl(mv.cover ?? mv.imgurl16v9 ?? mv.imgurl, '480y270')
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

interface SongTableProps {
  songs: Song[]
  fallbackCover?: string
  playTimeBySongId?: Record<number, number>
  currentSongId?: number
  isPlaying: boolean
  likedIds: Set<number>
  downloads: Record<number, DownloadProgressPayload>
  onPlay: (song: Song, queue: Song[]) => void
  onPlayNext?: (song: Song) => void
  onOpenArtist: (id: number) => void
  onOpenAlbum: (id: number) => void
  onToggleLike: (song: Song) => void
  onDownload: (song: Song) => void
  onShare: (song: Song) => void
  onOpenComments?: (song: Song) => void
  onAddToPlaylist?: (song: Song) => void
  onRemoveFromPlaylist?: (song: Song) => void
  onTrashFm?: (song: Song) => void
  onDeleteCloud?: (song: Song) => void
  onOpenSimilar?: (song: Song) => void
  onOpenMv?: (song: Song) => void
  selectable?: boolean
  selectedIds?: Set<number>
  onToggleSelect?: (songId: number) => void
}

const SONG_ROW_HEIGHT = 57
const SONG_OVERSCAN = 6

export function SongTable({
  songs,
  fallbackCover,
  playTimeBySongId,
  currentSongId,
  isPlaying,
  likedIds,
  downloads,
  onPlay,
  onPlayNext,
  onOpenArtist,
  onOpenAlbum,
  onToggleLike,
  onDownload,
  onShare,
  onOpenComments,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onTrashFm,
  onDeleteCloud,
  onOpenSimilar,
  onOpenMv,
  selectable = false,
  selectedIds,
  onToggleSelect,
}: SongTableProps) {
  const listWrapRef = useRef<HTMLDivElement | null>(null)
  const flashTimerRef = useRef<number | null>(null)
  const shouldVirtualize = songs.length > 60
  const [range, setRange] = useState({ start: 0, end: 40 })
  const [locateFlashSongId, setLocateFlashSongId] = useState<number | null>(null)
  const [isCurrentOffscreen, setIsCurrentOffscreen] = useState(false)
  const showPlayTime = Boolean(playTimeBySongId)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const ltInRoom = useListenTogetherStore((s) => s.inRoom)
  const ltRoomMode = useListenTogetherStore((s) => s.roomMode)
  const ltPushSong = useListenTogetherStore((s) => s.pushSong)

  const currentSongIndex = useMemo(
    () => (currentSongId ? songs.findIndex((s) => s.id === currentSongId) : -1),
    [songs, currentSongId],
  )

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current)
      }
    }
  }, [])

  const handleLocateCurrentSong = useCallback(() => {
    if (currentSongIndex < 0 || !currentSongId) return
    const listEl = listWrapRef.current
    if (!listEl) return

    let scrollEl: HTMLElement | null = listEl.parentElement
    while (scrollEl) {
      const oy = getComputedStyle(scrollEl).overflowY
      if (oy === 'auto' || oy === 'scroll') break
      scrollEl = scrollEl.parentElement
    }

    if (scrollEl) {
      const listTopInScroll =
        listEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop
      const rowTopInScroll = listTopInScroll + currentSongIndex * SONG_ROW_HEIGHT
      const targetTop = Math.max(
        0,
        rowTopInScroll - scrollEl.clientHeight / 2 + SONG_ROW_HEIGHT / 2,
      )
      scrollEl.scrollTo({ top: targetTop, behavior: 'smooth' })
    } else {
      const rowTopInDoc =
        listEl.getBoundingClientRect().top + window.scrollY + currentSongIndex * SONG_ROW_HEIGHT
      const targetTop = Math.max(
        0,
        rowTopInDoc - window.innerHeight / 2 + SONG_ROW_HEIGHT / 2,
      )
      window.scrollTo({ top: targetTop, behavior: 'smooth' })
    }

    setLocateFlashSongId(currentSongId)
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current)
    }
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null
      setLocateFlashSongId(null)
    }, 1100)
  }, [currentSongIndex, currentSongId])

  useEffect(() => {
    if (currentSongIndex < 0) return
    const listEl = listWrapRef.current
    if (!listEl) return

    let scrollEl: HTMLElement | null = listEl.parentElement
    while (scrollEl) {
      const oy = getComputedStyle(scrollEl).overflowY
      if (oy === 'auto' || oy === 'scroll') break
      scrollEl = scrollEl.parentElement
    }
    const targetScroll = scrollEl

    let rafId = 0
    const checkVisibility = () => {
      rafId = 0
      const listRect = listEl.getBoundingClientRect()
      const vpTop = targetScroll ? targetScroll.getBoundingClientRect().top : 0
      const vpBottom = targetScroll ? vpTop + targetScroll.clientHeight : window.innerHeight
      const rowTop = listRect.top + currentSongIndex * SONG_ROW_HEIGHT
      const rowBottom = rowTop + SONG_ROW_HEIGHT
      const offscreen = rowBottom <= vpTop + 4 || rowTop >= vpBottom - 4
      setIsCurrentOffscreen((prev) => (prev === offscreen ? prev : offscreen))
    }

    const scheduleCheck = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(checkVisibility)
      }
    }

    scheduleCheck()
    targetScroll?.addEventListener('scroll', scheduleCheck, { passive: true })
    window.addEventListener('scroll', scheduleCheck, { passive: true })
    window.addEventListener('resize', scheduleCheck, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleCheck) : null
    if (ro) {
      ro.observe(listEl)
      if (targetScroll) ro.observe(targetScroll)
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      targetScroll?.removeEventListener('scroll', scheduleCheck)
      window.removeEventListener('scroll', scheduleCheck)
      window.removeEventListener('resize', scheduleCheck)
      ro?.disconnect()
    }
  }, [currentSongIndex, songs.length])

  useEffect(() => {
    if (!showPlayTime) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [showPlayTime])

  useEffect(() => {
    if (!shouldVirtualize) return
    const listEl = listWrapRef.current
    if (!listEl) return

    let scrollEl: HTMLElement | null = listEl.parentElement
    while (scrollEl) {
      const oy = getComputedStyle(scrollEl).overflowY
      if (oy === 'auto' || oy === 'scroll') break
      scrollEl = scrollEl.parentElement
    }
    const targetScroll = scrollEl

    let rafId = 0
    const updateRange = () => {
      rafId = 0
      const vpH = targetScroll ? targetScroll.clientHeight : window.innerHeight
      const listRect = listEl.getBoundingClientRect()
      const scrollRectTop = targetScroll ? targetScroll.getBoundingClientRect().top : 0
      const visibleTop = Math.max(0, scrollRectTop - listRect.top)
      const visibleBottom = Math.max(0, scrollRectTop + vpH - listRect.top)

      const nextStart = Math.max(0, Math.floor(visibleTop / SONG_ROW_HEIGHT) - SONG_OVERSCAN)
      const nextEnd = Math.min(songs.length, Math.ceil(visibleBottom / SONG_ROW_HEIGHT) + SONG_OVERSCAN)

      setRange((prev) =>
        prev.start === nextStart && prev.end === nextEnd ? prev : { start: nextStart, end: nextEnd },
      )
    }

    const scheduleUpdate = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateRange)
      }
    }

    scheduleUpdate()
    targetScroll?.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdate) : null
    if (ro && targetScroll) ro.observe(targetScroll)

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      targetScroll?.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      ro?.disconnect()
    }
  }, [shouldVirtualize, songs.length])

  const startIdx = shouldVirtualize ? Math.min(range.start, songs.length) : 0
  const endIdx = shouldVirtualize ? Math.min(Math.max(startIdx, range.end), songs.length) : songs.length
  const visibleSongs = shouldVirtualize ? songs.slice(startIdx, endIdx) : songs

  useEffect(() => {
    if (!shouldVirtualize) return
    const fallbackThumb = fallbackCover ? normalizeImgUrl(fallbackCover, '80y80') : ''
    return scheduleLookaheadPrefetch(
      songs.length,
      startIdx,
      endIdx,
      (i) => getSongCover(songs[i], '80y80') || fallbackThumb,
      96,
      18,
      6,
      100,
    )
  }, [shouldVirtualize, songs, startIdx, endIdx, fallbackCover])

  const gridColsCls = showPlayTime
    ? 'grid-cols-[28px_40px_minmax(0,1.4fr)_124px_48px_72px] sm:grid-cols-[28px_40px_minmax(0,1.4fr)_minmax(0,1fr)_124px_48px_72px]'
    : 'grid-cols-[28px_40px_minmax(0,1.4fr)_124px_48px] sm:grid-cols-[28px_40px_minmax(0,1.4fr)_minmax(0,1fr)_124px_48px]'

  return (
    <div>
      <div className={`grid ${gridColsCls} items-center gap-3.5 px-3 py-2 text-[11px] font-medium text-[var(--am-text-faint)] border-b border-[var(--am-border-subtle)] mb-1`}>
        <span className="text-right">#</span>
        <span />
        <span>歌曲</span>
        <span className="hidden sm:block">专辑</span>
        <span />
        <span className="text-right">时长</span>
        {showPlayTime && <span className="text-right">播放时间</span>}
      </div>
      <div
        ref={listWrapRef}
        style={shouldVirtualize ? { height: songs.length * SONG_ROW_HEIGHT, position: 'relative' } : undefined}
      >
        <div
          style={
            shouldVirtualize
              ? {
                  transform: `translate3d(0, ${startIdx * SONG_ROW_HEIGHT}px, 0)`,
                  willChange: 'transform',
                }
              : undefined
          }
        >
          {visibleSongs.map((song, localIdx) => {
            const idx = startIdx + localIdx
            const isCurrent = currentSongId === song.id
            const thumb =
              getSongCover(song, '80y80') ||
              (fallbackCover ? normalizeImgUrl(fallbackCover, '80y80') : '')
            const artists = getSongArtistList(song)
            const albumId = song.al?.id ?? song.album?.id
            const albumName = song.al?.name ?? song.album?.name ?? ''
            const liked = likedIds.has(song.id)

            const handleRowContextMenu = (e: React.MouseEvent) => {
              const items: ContextMenuEntry[] = [
                {
                  label: '立即播放',
                  icon: 'play',
                  onSelect: () => onPlay(song, songs),
                },
                ...(onPlayNext
                  ? [
                      {
                        label: '下一首播放',
                        icon: 'next' as const,
                        onSelect: () => onPlayNext(song),
                      },
                    ]
                  : []),
                ...(ltInRoom && ltRoomMode === 'multi' && ltPushSong && song.id > 0
                  ? [
                      {
                        label: '推荐到一起听房间',
                        icon: 'next' as const,
                        onSelect: () => void ltPushSong(song),
                      },
                    ]
                  : []),
                {
                  label: liked ? '取消喜欢' : '喜欢这首歌',
                  icon: 'heart',
                  onSelect: () => onToggleLike(song),
                },
                ...(onAddToPlaylist
                  ? [
                      {
                        label: '收藏到歌单…',
                        icon: 'folder' as const,
                        onSelect: () => onAddToPlaylist(song),
                      },
                    ]
                  : []),
                {
                  label: '下载歌曲',
                  icon: 'download',
                  onSelect: () => onDownload(song),
                },
                ...(onOpenComments
                  ? [
                      {
                        label: '查看评论',
                        icon: 'comment' as const,
                        onSelect: () => onOpenComments(song),
                      },
                    ]
                  : []),
                ...(onOpenSimilar
                  ? [
                      {
                        label: '相似歌曲推荐',
                        icon: 'sparkles' as const,
                        onSelect: () => onOpenSimilar(song),
                      },
                    ]
                  : []),
                ...(onOpenMv && (song.mv ?? 0) > 0
                  ? [
                      {
                        label: '播放 MV',
                        icon: 'film' as const,
                        onSelect: () => onOpenMv(song),
                      },
                    ]
                  : []),
                {
                  label: '分享…',
                  icon: 'share',
                  onSelect: () => onShare(song),
                },
                { separator: true },
                ...(albumId && albumName
                  ? [
                      {
                        label: `前往专辑「${albumName}」`,
                        icon: 'disc' as const,
                        onSelect: () => onOpenAlbum(albumId),
                      },
                    ]
                  : []),
                ...(artists[0]?.id
                  ? [
                      {
                        label: `前往歌手「${artists[0].name}」`,
                        icon: 'user' as const,
                        onSelect: () => onOpenArtist(artists[0].id),
                      },
                    ]
                  : []),
                {
                  label: '复制歌曲链接',
                  icon: 'copy',
                  onSelect: () =>
                    void copyTextWithToast(`https://music.163.com/#/song?id=${song.id}`, '歌曲链接'),
                },
                ...(onRemoveFromPlaylist
                  ? [
                      { separator: true as const },
                      {
                        label: '从当前歌单移除',
                        icon: 'trash' as const,
                        danger: true,
                        onSelect: () => onRemoveFromPlaylist(song),
                      },
                    ]
                  : []),
              ]
              openActionMenu(e, items)
            }

            const isSelected = Boolean(selectable && selectedIds?.has(song.id))

            return (
              <div
                key={`${song.id}-${idx}`}
                onClick={() => {
                  if (selectable && onToggleSelect) {
                    onToggleSelect(song.id)
                  } else {
                    onPlay(song, songs)
                  }
                }}
                onContextMenu={handleRowContextMenu}
                className={`group h-[57px] grid ${gridColsCls} items-center gap-3.5 px-3 rounded-lg cursor-pointer transition-colors duration-150 ${
                  isSelected
                    ? 'bg-[rgba(var(--am-accent-rgb),0.12)] ring-1 ring-[rgba(var(--am-accent-rgb),0.3)] text-[var(--am-text-primary)]'
                    : isCurrent
                      ? `bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]${
                          locateFlashSongId === song.id ? ' ring-1 ring-[var(--am-accent)]' : ''
                        }`
                      : idx % 2 === 1
                        ? 'bg-[var(--am-bg-stripe)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)]'
                        : 'hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)]'
                }`}
              >
              <span className="text-xs text-[var(--am-text-faint)] text-right tabular-nums flex items-center justify-end">
                {selectable ? (
                  isSelected ? (
                    <CheckSquare className="w-4 h-4 text-[var(--am-accent)]" />
                  ) : (
                    <Square className="w-4 h-4 text-[var(--am-text-muted)]" />
                  )
                ) : isCurrent ? (
                  isPlaying ? (
                    <span className="inline-flex items-end gap-[2px] h-3.5">
                      <span className="w-[2.5px] bg-[var(--am-accent)] rounded-full am-eq-bar-1" />
                      <span className="w-[2.5px] bg-[var(--am-accent)] rounded-full am-eq-bar-2" />
                      <span className="w-[2.5px] bg-[var(--am-accent)] rounded-full am-eq-bar-3" />
                    </span>
                  ) : (
                    <Play className="w-3.5 h-3.5 inline fill-current text-[var(--am-accent)]" />
                  )
                ) : (
                  idx + 1
                )}
              </span>
              <SmoothImage
                src={thumb}
                alt={song.name}
                thumbSize={96}
                wrapperClassName="w-10 h-10 rounded-md ring-1 ring-[var(--am-border)]"
                className="w-full h-full object-cover"
              />
              <div className="min-w-0">
                <div className="text-[13px] font-medium truncate flex items-center gap-1.5">
                  <span className="truncate">{song.name}</span>
                  {onOpenMv && (song.mv ?? song.mvid ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenMv(song)
                      }}
                      title="播放 MV"
                      className="px-1 py-0.2 rounded border border-[var(--am-accent)]/50 text-[9px] font-bold text-[var(--am-accent)] hover:bg-[var(--am-accent)] hover:text-white leading-tight shrink-0 cursor-pointer transition"
                    >
                      MV
                    </button>
                  )}
                </div>
                <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                  {artists.map((ar, i) => (
                    <span key={`${ar.id}-${i}`}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenArtist(ar.id)
                        }}
                        className="hover:text-[var(--am-text-primary)] cursor-pointer transition"
                      >
                        {ar.name}
                      </button>
                      {i < artists.length - 1 && ' / '}
                    </span>
                  ))}
                  {artists.length === 0 && '未知歌手'}
                </div>
              </div>
              <div className="hidden sm:block min-w-0 text-xs text-[var(--am-text-muted)] truncate">
                {albumId && albumName ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenAlbum(albumId)
                    }}
                    className="hover:text-[var(--am-text-primary)] transition truncate max-w-full text-left cursor-pointer"
                  >
                    {albumName}
                  </button>
                ) : (
                  <span>{albumName}</span>
                )}
              </div>
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-center justify-end gap-1"
              >
                <button
                  onClick={() => onToggleLike(song)}
                  title={liked ? '取消喜欢' : '喜欢'}
                  className={`p-1.5 rounded-md inline-flex items-center justify-center am-press cursor-pointer transition-opacity duration-150 ${
                    liked
                      ? 'text-[var(--am-accent)] opacity-100'
                      : 'text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                </button>
                {onOpenComments && (
                  <button
                    onClick={() => onOpenComments(song)}
                    title="评论"
                    className="p-1.5 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => onDownload(song)}
                  title="下载到默认目录"
                  className="p-1.5 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                >
                  {downloads[song.id]?.status === 'downloading' ? (
                    <span className="text-[10px] font-semibold text-[var(--am-accent)] tabular-nums">
                      {downloads[song.id].percent}%
                    </span>
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                </button>
                {onTrashFm && (
                  <button
                    onClick={() => onTrashFm(song)}
                    title="不喜欢（移入垃圾桶）"
                    className="p-1.5 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                )}
                {onDeleteCloud && (
                  <button
                    onClick={() => onDeleteCloud(song)}
                    title="从云盘删除"
                    className="p-1.5 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => onShare(song)}
                  title="分享"
                  className="p-1.5 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-xs text-[var(--am-text-faint)] text-right tabular-nums">
                {formatDurationMs(getSongDurationMs(song))}
              </div>
              {showPlayTime && (
                <div className="text-xs text-[var(--am-text-faint)] text-right tabular-nums whitespace-nowrap">
                  {formatPlayTime(playTimeBySongId?.[song.id], nowMs)}
                </div>
              )}
            </div>
            )
          })}
        </div>
      </div>
      {currentSongIndex >= 0 && (
        <button
          type="button"
          onClick={handleLocateCurrentSong}
          title="定位到当前播放歌曲"
          aria-label="定位到当前播放歌曲"
          aria-hidden={!isCurrentOffscreen}
          tabIndex={isCurrentOffscreen ? 0 : -1}
          className={`fixed right-6 bottom-6 z-30 w-10 h-10 rounded-full bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-card)] text-[var(--am-text-secondary)] hover:text-[var(--am-accent)] hover:border-[rgba(var(--am-accent-rgb),0.45)] flex items-center justify-center am-press cursor-pointer transition-opacity duration-200 ease-out focus:outline-none ${
            isCurrentOffscreen
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <LocateFixed className="w-[18px] h-[18px]" />
        </button>
      )}
    </div>
  )
}
