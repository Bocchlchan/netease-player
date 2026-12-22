import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Heart, Loader2, Play, Quote, X } from 'lucide-react'
import QRCode from 'qrcode'
import {
  getSongArtists,
  getVinylCheckinDetail,
  normalizeImgUrl,
  type Song,
  type UserProfile,
  type VinylCheckinDetail,
} from '../api/netease'
import { AnimatedNumber } from './AnimatedNumber'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothHeight } from './SmoothHeight'
import { SmoothImage } from './SmoothImage'

interface VinylCheckinModalProps {
  open: boolean
  user: UserProfile | null
  likedIds: Set<number>
  onClose: () => void
  onPlaySong: (song: Song) => void
  onToggleLike: (song: Song) => void
}

function openExternalUrl(url: string) {
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

function VinylCheckinBody({
  likedIds,
  onPlaySong,
  onToggleLike,
}: {
  likedIds: Set<number>
  onPlaySong: (song: Song) => void
  onToggleLike: (song: Song) => void
}) {
  const [detail, setDetail] = useState<VinylCheckinDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')

  const reload = useCallback(() => {
    setLoading(true)
    setError('')
    setQrDataUrl('')
    void getVinylCheckinDetail(Date.now())
      .then((res) => {
        setDetail(res)
      })
      .catch((err) => {
        setError(
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '登录已过期，请重新登录'
            : err instanceof Error
              ? err.message
              : '获取乐签详情失败',
        )
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    void getVinylCheckinDetail(Date.now())
      .then((res) => {
        if (!active) return
        setDetail(res)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '登录已过期，请重新登录'
            : err instanceof Error
              ? err.message
              : '获取乐签详情失败',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const qrTarget = detail?.jumpUrl ?? ''
  useEffect(() => {
    if (!qrTarget) return
    let active = true
    void QRCode.toDataURL(qrTarget, { width: 120, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [qrTarget])

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在加载今日乐签…</span>
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="py-12 px-6 text-center space-y-3">
        <p className="text-xs text-[var(--am-text-muted)]">{error || '暂无乐签记录'}</p>
        <button
          type="button"
          onClick={reload}
          className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer"
        >
          重新加载
        </button>
      </div>
    )
  }

  const d = new Date(detail.time)
  const monthStr = String(d.getMonth() + 1)
  const dayStr = String(d.getDate())
  const song = detail.song
  const isLiked = song ? likedIds.has(song.id) : false
  const totalDay = detail.monthCheckInTotalDay
  const nextPrize =
    typeof totalDay === 'number'
      ? detail.prizes.find((p) => p.day > totalDay && !p.claimed)
      : detail.prizes.find((p) => !p.claimed)
  const remainDays =
    nextPrize && typeof totalDay === 'number' ? Math.max(0, nextPrize.day - totalDay) : undefined

  return (
    <div className="text-left">
      <div className="px-6 pt-5 pb-5 space-y-4">
        <div className="flex items-baseline gap-1.5 text-[var(--am-text-muted)]">
          <span className="text-sm font-semibold tabular-nums text-[var(--am-text-primary)]">
            {monthStr}
          </span>
          <span className="text-xs">月</span>
          <span className="text-[var(--am-border)] mx-0.5">/</span>
          <span className="text-sm font-semibold tabular-nums text-[var(--am-text-primary)]">
            {dayStr}
          </span>
          <span className="text-xs">日</span>
          <span className="ml-2 text-[11px] text-[var(--am-text-faint)]">黑胶乐签</span>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_168px] gap-5 items-stretch">
          <div className="min-w-0 flex flex-col justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h2
                className="text-[22px] font-bold tracking-tight text-[var(--am-text-primary)] leading-snug line-clamp-2"
                title={song?.name}
              >
                {song?.name || '今日乐签'}
              </h2>
              {song && (
                <p className="text-xs text-[var(--am-text-muted)] truncate">
                  {getSongArtists(song)}
                  {song.al?.name ? ` · ${song.al.name}` : ''}
                </p>
              )}
            </div>

            {detail.wishWords && (
              <div className="space-y-2">
                <Quote className="w-4 h-4 text-[var(--am-accent)] opacity-70" />
                <p className="text-[13px] leading-relaxed text-[var(--am-text-secondary)]">
                  {detail.wishWords}
                </p>
                <div className="text-right text-[11px] text-[var(--am-text-faint)]">
                  — {detail.wishUserNickname || '今日音乐寄语'}
                </div>
              </div>
            )}
          </div>

          <div className="relative w-[168px] h-[168px] rounded-2xl overflow-hidden bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] shrink-0 group">
            {song?.al?.picUrl ? (
              <SmoothImage
                src={normalizeImgUrl(song.al.picUrl, '360y360')}
                alt={song.name}
                wrapperClassName="w-full h-full"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-[var(--am-text-faint)]">
                暂无封面
              </div>
            )}
            {song && (
              <>
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent pointer-events-none" />
                <div className="absolute bottom-2.5 right-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={isLiked ? '取消喜欢' : '喜欢这首歌'}
                    onClick={() => onToggleLike(song)}
                    className={`w-8 h-8 rounded-full inline-flex items-center justify-center backdrop-blur-sm transition cursor-pointer am-press ${
                      isLiked
                        ? 'bg-[rgba(var(--am-accent-rgb),0.9)] text-white'
                        : 'bg-black/45 hover:bg-black/65 text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    aria-label={`播放 ${song.name}`}
                    onClick={() => onPlaySong(song)}
                    className="w-8 h-8 rounded-full bg-white text-black hover:scale-105 inline-flex items-center justify-center shadow transition cursor-pointer am-press"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mx-6 border-t-2 border-dotted border-[var(--am-border)]" />

      <div className="px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-6">
          {typeof totalDay === 'number' && (
            <div className="space-y-0.5">
              <div className="text-[11px] text-[var(--am-text-muted)]">本月累计打卡</div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold tabular-nums text-[var(--am-text-primary)] leading-none">
                  <AnimatedNumber value={totalDay} duration={480} />
                </span>
                <span className="text-xs text-[var(--am-text-muted)]">天</span>
              </div>
            </div>
          )}

          {nextPrize && (
            <div className="space-y-0.5">
              <div className="text-[11px] text-[var(--am-text-muted)]">
                {typeof remainDays === 'number' ? `再打卡 ${remainDays} 天可得` : `累计 ${nextPrize.day} 天可得`}
              </div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold tabular-nums text-[var(--am-text-primary)] leading-none">
                  {nextPrize.unitNum > 0 ? (
                    <AnimatedNumber value={nextPrize.unitNum} duration={560} />
                  ) : (
                    nextPrize.showSubTitle || nextPrize.prizeShowName
                  )}
                </span>
                <span className="text-xs text-[var(--am-text-muted)]">
                  {nextPrize.unitNum > 0 ? (nextPrize.prizeShowName || nextPrize.showSubTitle) : ''}
                </span>
              </div>
            </div>
          )}
        </div>

        {qrDataUrl && detail.jumpUrl ? (
          <button
            type="button"
            onClick={() => openExternalUrl(detail.jumpUrl!)}
            title="点击在浏览器打开会员中心"
            className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-2 flex items-center gap-3 hover:bg-[var(--am-bg-surface-hover)] transition cursor-pointer"
          >
            <div className="text-right space-y-0.5">
              <div className="text-[11px] text-[var(--am-text-secondary)]">
                云音乐APP扫码去会员中心
              </div>
              <div className="text-[11px] font-semibold text-[var(--am-accent)]">
                会员每日打卡得成长值
              </div>
            </div>
            <img
              src={qrDataUrl}
              alt="会员中心二维码"
              className="w-12 h-12 rounded-md bg-white p-0.5 shrink-0"
            />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openExternalUrl(detail.jumpUrl || 'https://music.163.com/member')}
            className="h-8 px-3 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <span>前往会员中心</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

export function VinylCheckinModal({
  open,
  user,
  likedIds,
  onClose,
  onPlaySong,
  onToggleLike,
}: VinylCheckinModalProps) {
  const [cachedUser, setCachedUser] = useState(user)
  if (user && user !== cachedUser) setCachedUser(user)
  const { rendered, closing } = useAnimatedPresence(Boolean(open && user), 170)
  const activeUser = user ?? cachedUser
  if (!rendered || !activeUser) return null
  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[500px] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] relative overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <button
          type="button"
          aria-label="关闭乐签详情"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-full hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <SmoothHeight duration={260}>
          <VinylCheckinBody
            key={activeUser.userId}
            likedIds={likedIds}
            onPlaySong={onPlaySong}
            onToggleLike={onToggleLike}
          />
        </SmoothHeight>
      </div>
    </div>
  )
}
