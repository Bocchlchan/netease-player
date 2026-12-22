import { useState } from 'react'
import { MessageSquare, Play, ThumbsUp } from 'lucide-react'
import {
  getSongArtists,
  normalizeImgUrl,
  type Album,
  type DynamicEventItem,
  type PlaylistSummary,
  type Song,
} from '../api/netease'
import { isImageMarkedFailed } from '../core/imageLoader'
import type { CommentTarget } from './CommentDrawer'
import { SmoothImage } from './SmoothImage'

export function buildEventPicCandidates(
  pic: NonNullable<DynamicEventItem['pics']>[number],
  param: string,
): string[] {
  const rawList = [pic.originUrl, pic.pcSquareUrl, pic.squareUrl, pic.rectangleUrl].filter(
    (u): u is string => Boolean(u && u.trim()),
  )
  const out: string[] = []
  const seen = new Set<string>()
  const push = (u?: string) => {
    if (!u || seen.has(u)) return
    seen.add(u)
    out.push(u)
  }
  for (const raw of rawList) {
    push(normalizeImgUrl(raw, param))
  }
  for (const raw of rawList) {
    push(raw.replace(/^http:\/\//, 'https://'))
  }
  return out
}

function EventPicImage({
  pic,
  param,
  thumbSize,
}: {
  pic: NonNullable<DynamicEventItem['pics']>[number]
  param: string
  thumbSize: number
}) {
  const candidates = buildEventPicCandidates(pic, param)
  const [idx, setIdx] = useState(() => {
    const firstAlive = candidates.findIndex((u) => !isImageMarkedFailed(u))
    return firstAlive >= 0 ? firstAlive : 0
  })
  const src = candidates[idx] ?? ''

  return (
    <SmoothImage
      src={src}
      alt="动态图片"
      thumbSize={thumbSize}
      wrapperClassName="aspect-square rounded-xl overflow-hidden ring-1 ring-[var(--am-border-subtle)]"
      className="w-full h-full object-cover"
      onImageError={() => {
        setIdx((prev) => (prev + 1 < candidates.length ? prev + 1 : prev))
      }}
    />
  )
}

export function DynamicEventCard({
  ev,
  idx,
  isLiked,
  likeCount,
  onLike,
  onPlaySong,
  onOpenAlbum,
  onOpenPlaylist,
  onOpenUserProfile,
  onOpenComments,
}: {
  ev: DynamicEventItem
  idx: number
  isLiked: boolean
  likeCount: number
  onLike: (ev: DynamicEventItem) => void
  onPlaySong?: (song: Song) => void
  onOpenAlbum?: (id: number) => void
  onOpenPlaylist?: (id: number) => void
  onOpenUserProfile?: (uid: number) => void
  onOpenComments?: (target: CommentTarget) => void
}) {
  let parsed: {
    msg?: string
    song?: Song
    album?: Album
    playlist?: PlaylistSummary
    event?: DynamicEventItem
  } = {}
  try {
    parsed = JSON.parse(ev.json) as typeof parsed
  } catch {
    // ignore malformed json
  }
  let forwardedMsg = ''
  let forwardedNick = ''
  if (parsed.event && typeof parsed.event === 'object' && parsed.event.json) {
    forwardedNick = parsed.event.user?.nickname ?? ''
    try {
      const inner = JSON.parse(parsed.event.json) as { msg?: string }
      forwardedMsg = typeof inner.msg === 'string' ? inner.msg : ''
    } catch {
      // ignore malformed forwarded json
    }
  }
  const hasVisibleBody = Boolean(
    parsed.msg ||
      parsed.song ||
      parsed.album ||
      parsed.playlist ||
      (ev.pics && ev.pics.length > 0) ||
      forwardedMsg ||
      forwardedNick,
  )
  const threadId = ev.info?.threadId
  const dt = new Date(ev.eventTime)
  const timeText = `${dt.getMonth() + 1}月${dt.getDate()}日 ${String(dt.getHours()).padStart(
    2,
    '0',
  )}:${String(dt.getMinutes()).padStart(2, '0')}`

  return (
    <article
      style={idx < 10 ? { animationDelay: `${idx * 30}ms` } : undefined}
      className={`p-4 rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] space-y-3 ${
        idx < 10 ? 'am-grid-item-enter' : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onOpenUserProfile?.(ev.user.userId)}
          className="shrink-0 cursor-pointer"
        >
          <SmoothImage
            src={normalizeImgUrl(ev.user.avatarUrl, '80y80')}
            alt={ev.user.nickname}
            wrapperClassName="w-10 h-10 rounded-full ring-1 ring-[var(--am-border)]"
            className="w-full h-full object-cover"
          />
        </button>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpenUserProfile?.(ev.user.userId)}
            className="text-sm font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate block"
          >
            {ev.user.nickname}
          </button>
          <div className="text-[11px] text-[var(--am-text-faint)]">{timeText}</div>
        </div>
      </div>

      {parsed.msg && (
        <p className="text-[13px] text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-wrap select-text">
          {parsed.msg}
        </p>
      )}

      {parsed.song && (
        <button
          type="button"
          onClick={() => onPlaySong?.(parsed.song!)}
          className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
        >
          <SmoothImage
            src={normalizeImgUrl(
              parsed.song.al?.picUrl ?? parsed.song.album?.picUrl,
              '100y100',
            )}
            alt={parsed.song.name}
            wrapperClassName="w-11 h-11 rounded-lg shrink-0"
            className="w-full h-full object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
              {parsed.song.name}
            </div>
            <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
              {getSongArtists(parsed.song)}
            </div>
          </div>
          <Play className="w-4 h-4 text-[var(--am-accent)] fill-current shrink-0" />
        </button>
      )}

      {parsed.album && (
        <button
          type="button"
          onClick={() => onOpenAlbum?.(parsed.album!.id)}
          className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
        >
          <SmoothImage
            src={normalizeImgUrl(parsed.album.picUrl, '100y100')}
            alt={parsed.album.name}
            wrapperClassName="w-11 h-11 rounded-lg shrink-0"
            className="w-full h-full object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
              专辑 · {parsed.album.name}
            </div>
            <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
              {parsed.album.artist?.name ?? ''}
            </div>
          </div>
        </button>
      )}

      {parsed.playlist && (
        <button
          type="button"
          onClick={() => onOpenPlaylist?.(parsed.playlist!.id)}
          className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
        >
          <SmoothImage
            src={normalizeImgUrl(
              parsed.playlist.coverImgUrl ?? parsed.playlist.picUrl,
              '100y100',
            )}
            alt={parsed.playlist.name}
            wrapperClassName="w-11 h-11 rounded-lg shrink-0"
            className="w-full h-full object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
              歌单 · {parsed.playlist.name}
            </div>
          </div>
        </button>
      )}

      {(forwardedNick || forwardedMsg) ? (
        <div className="p-3 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-xs text-[var(--am-text-muted)] space-y-1 leading-relaxed">
          {forwardedNick && (
            <div className="font-medium text-[var(--am-text-secondary)]">@{forwardedNick}</div>
          )}
          {forwardedMsg && <p className="whitespace-pre-wrap select-text">{forwardedMsg}</p>}
        </div>
      ) : !hasVisibleBody && ev.type === 22 ? (
        <div className="px-3 py-2.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-xs text-[var(--am-text-faint)]">
          转发的原动态已删除或暂不可见
        </div>
      ) : null}

      {ev.pics && ev.pics.length > 0 && (
        <div
          className={
            ev.pics.length === 1
              ? 'w-full max-w-[320px]'
              : ev.pics.length === 2 || ev.pics.length === 4
                ? 'grid grid-cols-2 gap-2'
                : 'grid grid-cols-3 gap-2'
          }
        >
          {ev.pics.slice(0, 6).map((pic, picIdx) => (
            <EventPicImage
              key={`${ev.id}-${picIdx}`}
              pic={pic}
              param={ev.pics?.length === 1 ? '480y480' : '240y240'}
              thumbSize={ev.pics?.length === 1 ? 400 : 240}
            />
          ))}
        </div>
      )}

      {threadId && (
        <div className="pt-1 flex items-center gap-4 text-xs text-[var(--am-text-muted)]">
          <button
            type="button"
            onClick={() => onLike(ev)}
            className={`inline-flex items-center gap-1 cursor-pointer transition ${
              isLiked ? 'text-[var(--am-accent)] font-medium' : 'hover:text-[var(--am-text-primary)]'
            }`}
          >
            <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            <span className="tabular-nums">{likeCount > 0 ? likeCount : '赞'}</span>
          </button>
          {onOpenComments && (
            <button
              type="button"
              onClick={() =>
                onOpenComments({
                  type: 'event',
                  id: threadId,
                  title: `${ev.user.nickname} 的动态`,
                  subtitle: parsed.msg?.slice(0, 30),
                })
              }
              className="inline-flex items-center gap-1 hover:text-[var(--am-text-primary)] cursor-pointer transition"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                {ev.info?.commentCount ? ev.info.commentCount : '评论'}
              </span>
            </button>
          )}
        </div>
      )}
    </article>
  )
}
