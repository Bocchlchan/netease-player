import { useEffect, useState } from 'react'
import {
  Award,
  CalendarHeart,
  Clock,
  Disc3,
  Film,
  Flame,
  Heart,
  History,
  LogIn,
  Music2,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react'
import {
  getCachedSongListenMemory,
  getSongArtists,
  getSongCover,
  getSongDurationMs,
  getSongListenMemory,
  type Song,
  type SongMemoryStats,
  type UserProfile,
} from '../api/netease'
import { SmoothHeight } from './SmoothHeight'
import { SmoothImage } from './SmoothImage'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'

function formatDurationMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
}

function formatRecentDateTime(ts: number | undefined): string | null {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return null
  const ms = ts < 1e11 ? ts * 1000 : ts
  if (ms < 946_684_800_000) return null
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function SongMemoryModal({
  song,
  user,
  recentPlayTime,
  isLiked = false,
  fallbackCover,
  onClose,
  onRequireLogin,
}: {
  song: Song | null
  user: UserProfile | null
  recentPlayTime?: number
  isLiked?: boolean
  fallbackCover?: string
  onClose: () => void
  onRequireLogin: () => void
}) {
  const songId = song?.id ?? 0
  const songDurationMs = song ? getSongDurationMs(song) : 0
  const userId = user?.userId ?? null
  const [cachedSong, setCachedSong] = useState(song)
  if (song && song !== cachedSong) setCachedSong(song)
  const { rendered, closing } = useAnimatedPresence(Boolean(song), 170)
  const activeSong = song ?? cachedSong

  const [fetchedKey, setFetchedKey] = useState('')
  const [stats, setStats] = useState<SongMemoryStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)

  const requestKey = userId && songId > 0 ? `${userId}:${songId}:${reloadNonce}` : ''

  useEffect(() => {
    if (!song) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [song, onClose])

  useEffect(() => {
    if (!requestKey || !userId || songId <= 0) return
    let cancelled = false
    const force = reloadNonce > 0
    const cached = force ? undefined : getCachedSongListenMemory(songId, userId)
    if (cached) {
      queueMicrotask(() => {
        if (cancelled) return
        setStats(cached)
        setError(null)
        setFetchedKey(requestKey)
      })
      return () => {
        cancelled = true
      }
    }

    void getSongListenMemory(songId, { songDurationMs, userId, force })
      .then((res) => {
        if (cancelled) return
        setStats(res)
        setError(null)
        setFetchedKey(requestKey)
      })
      .catch((err) => {
        if (cancelled) return
        setStats(null)
        setError(err instanceof Error ? err.message : '读取回忆坐标失败')
        setFetchedKey(requestKey)
      })

    return () => {
      cancelled = true
    }
  }, [requestKey, songId, songDurationMs, userId, reloadNonce])

  if (!rendered || !activeSong) return null

  const loading = Boolean(requestKey) && fetchedKey !== requestKey
  const activeStats = requestKey && fetchedKey === requestKey ? stats : null
  const activeError = requestKey && fetchedKey === requestKey ? error : null

  const cover = getSongCover(activeSong, '120y120') || fallbackCover || ''
  const artistsText = getSongArtists(activeSong)
  const albumName = activeSong.al?.name ?? activeSong.album?.name ?? ''
  const recentText = formatRecentDateTime(recentPlayTime)

  const durationMinutes =
    activeStats?.totalDurationMinutes ?? activeStats?.estimatedDurationMinutes ?? null
  const durationLabel =
    durationMinutes === null
      ? null
      : activeStats?.totalDurationMinutes !== null
        ? `累计 ${formatDurationMinutes(durationMinutes)}`
        : `约 ${formatDurationMinutes(durationMinutes)}`

  const wiki = activeStats?.wiki
  const hasWiki = Boolean(
    wiki &&
      (wiki.genres.length > 0 ||
        wiki.tags.length > 0 ||
        wiki.languages.length > 0 ||
        wiki.bpm ||
        wiki.awards.length > 0 ||
        wiki.entertainments.length > 0),
  )

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[520px] max-h-[82vh] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-[var(--am-accent)] shrink-0" />
            <span className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
              回忆坐标
            </span>
          </div>
          <div className="flex items-center gap-1">
            {user && songId > 0 && (
              <button
                type="button"
                disabled={loading}
                onClick={() => setReloadNonce((n) => n + 1)}
                title="刷新回忆坐标"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <SmoothHeight duration={260}>
          <div className="max-h-[calc(82vh-54px)] overflow-y-auto no-scrollbar px-5 pt-4 pb-7 space-y-5 am-fade-y-tight">
            <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)]">
              {cover ? (
                <SmoothImage
                  src={cover}
                  alt={activeSong.name}
                  wrapperClassName="w-12 h-12 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-[var(--am-bg-card)] border border-[var(--am-border)] flex items-center justify-center text-[var(--am-text-muted)] shrink-0">
                  <Disc3 className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold text-[var(--am-text-primary)] truncate">
                  {activeSong.name}
                </div>
              <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                {artistsText}
                {albumName ? ` · ${albumName}` : ''}
              </div>
            </div>
            {isLiked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.12)] text-[11px] font-medium text-[var(--am-accent)] shrink-0">
                <Heart className="w-3 h-3 fill-current" />
                <span>已红心</span>
              </span>
            )}
          </div>

          {songId <= 0 ? (
            <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-6 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--am-text-primary)]">
                本地音频暂无云端回忆坐标
              </p>
              <p className="text-xs text-[var(--am-text-muted)]">
                仅网易云音乐在线曲库支持查询初次收听时间与历史收听统计
              </p>
              {recentText && (
                <p className="text-xs text-[var(--am-text-secondary)] pt-1">
                  最近播放：{recentText}
                </p>
              )}
            </div>
          ) : !user || activeStats?.needLogin ? (
            <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--am-text-primary)]">
                登录后查看你的专属听歌记忆
              </p>
              <p className="text-xs text-[var(--am-text-muted)]">
                登录网易云音乐账号即可回溯第一次听《{activeSong.name}》的时间与累计播放记录
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onRequireLogin()
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold hover:brightness-110 am-press cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>去登录</span>
              </button>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-xs text-[var(--am-text-muted)]">
              正在获取《{activeSong.name}》的回忆坐标...
            </div>
          ) : activeError ? (
            <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-6 text-center space-y-3">
              <p className="text-xs text-[var(--am-text-secondary)]">{activeError}</p>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重试</span>
              </button>
            </div>
          ) : (
            <>
              {activeStats?.firstListen ? (
                <div className="rounded-2xl bg-gradient-to-br from-[rgba(var(--am-accent-rgb),0.15)] via-[var(--am-bg-surface)] to-[var(--am-bg-card)] border border-[rgba(var(--am-accent-rgb),0.24)] p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--am-accent)]">
                      <CalendarHeart className="w-4 h-4" />
                      <span>第一次听这首歌</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeStats.firstListen.season && (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[10px] font-medium text-[var(--am-text-secondary)]">
                          {activeStats.firstListen.season}
                        </span>
                      )}
                      {activeStats.firstListen.period && (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[10px] font-medium text-[var(--am-text-secondary)]">
                          {activeStats.firstListen.period}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[10px] font-medium text-[var(--am-text-secondary)]">
                        {activeStats.firstListen.weekday}
                      </span>
                    </div>
                  </div>
                  <div className="text-2xl font-bold text-[var(--am-text-primary)] tracking-tight tabular-nums">
                    {activeStats.firstListen.formattedDate}
                  </div>
                  <p className="text-xs text-[var(--am-text-secondary)]">
                    {activeStats.firstListen.daysAgo === 0
                      ? '就在今天，你第一次遇见了这首歌'
                      : `距今已 ${activeStats.firstListen.daysAgo} 天 · 你们相遇的第 ${activeStats.firstListen.companionshipDays} 天`}
                  </p>
                  {activeStats.firstListen.desc && (
                    <p className="text-xs text-[var(--am-text-muted)] pt-0.5">
                      {activeStats.firstListen.desc}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-5 text-center space-y-1.5">
                  <p className="text-sm font-medium text-[var(--am-text-primary)]">
                    暂未生成《{activeSong.name}》的初次听歌坐标
                  </p>
                  <p className="text-xs text-[var(--am-text-muted)]">
                    你可能还未完整收听过这首歌，或初次收听记录将在次日更新
                  </p>
                </div>
              )}

              {((activeStats && activeStats.totalPlayCount !== null) ||
                activeStats?.playMost ||
                activeStats?.firstLikeDate ||
                activeStats?.redHeartDesc ||
                (activeStats && activeStats.redHeartCount !== null) ||
                recentText) && (
                <div className="grid grid-cols-2 gap-2.5">
                  {activeStats && activeStats.totalPlayCount !== null && (
                    <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--am-text-muted)]">
                        <Music2 className="w-3.5 h-3.5" />
                        <span>累计播放</span>
                      </div>
                      <div className="text-base font-bold text-[var(--am-text-primary)] tabular-nums">
                        {activeStats.totalPlayCount} 次
                      </div>
                      {durationLabel && (
                        <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
                          {durationLabel}
                        </div>
                      )}
                    </div>
                  )}

                  {activeStats?.playMost && (
                    <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--am-text-muted)]">
                        <Flame className="w-3.5 h-3.5 text-[var(--am-accent)]" />
                        <span>单日循环最多</span>
                      </div>
                      <div className="text-base font-bold text-[var(--am-text-primary)] tabular-nums">
                        {activeStats.playMost.count} 次
                      </div>
                      <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
                        {activeStats.playMost.formattedDate}
                      </div>
                    </div>
                  )}

                  {activeStats?.firstLikeDate ? (
                    <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--am-text-muted)]">
                        <Heart className="w-3.5 h-3.5 text-[var(--am-accent)]" />
                        <span>首次红心</span>
                      </div>
                      <div className="text-sm font-semibold text-[var(--am-text-primary)] tabular-nums">
                        {activeStats.firstLikeDate}
                      </div>
                    </div>
                  ) : activeStats && (activeStats.redHeartDesc || activeStats.redHeartCount !== null) ? (
                    <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--am-text-muted)]">
                        <Heart className="w-3.5 h-3.5 text-[var(--am-accent)]" />
                        <span>全网红心</span>
                      </div>
                      <div className="text-base font-bold text-[var(--am-text-primary)] tabular-nums">
                        {activeStats.redHeartDesc ??
                          `${activeStats.redHeartCount?.toLocaleString('zh-CN')} 人`}
                      </div>
                      <div className="text-[11px] text-[var(--am-text-muted)]">全网收藏共鸣</div>
                    </div>
                  ) : null}

                  {recentText && (
                    <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--am-text-muted)]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>最近播放</span>
                      </div>
                      <div className="text-[13px] font-semibold text-[var(--am-text-primary)] tabular-nums">
                        {recentText}
                      </div>
                      <div className="text-[11px] text-[var(--am-text-muted)]">最近听歌同步记录</div>
                    </div>
                  )}
                </div>
              )}

              {activeStats && activeStats.extraNotes.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--am-text-muted)] uppercase tracking-wider">
                    记忆片段
                  </h3>
                  <div className="space-y-2">
                    {activeStats.extraNotes.map((note, idx) => (
                      <div
                        key={`${note.title}-${idx}`}
                        className="px-3.5 py-2.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)]"
                      >
                        <div className="text-xs font-medium text-[var(--am-text-primary)]">
                          {note.title}
                        </div>
                        {(note.subtitle || note.description) && (
                          <div className="text-[11px] text-[var(--am-text-muted)] mt-0.5">
                            {[note.subtitle, note.description].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {hasWiki && wiki && (
                <section className="space-y-2.5 pt-1">
                  <h3 className="text-xs font-semibold text-[var(--am-text-muted)] uppercase tracking-wider">
                    音乐百科
                  </h3>
                  <div className="p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-2.5 text-xs">
                    {(wiki.genres.length > 0 || wiki.languages.length > 0 || wiki.bpm) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[var(--am-text-secondary)]">
                        {wiki.genres.length > 0 && (
                          <span>
                            <span className="text-[var(--am-text-muted)]">曲风：</span>
                            {wiki.genres.join(' / ')}
                          </span>
                        )}
                        {wiki.languages.length > 0 && (
                          <span>
                            <span className="text-[var(--am-text-muted)]">语种：</span>
                            {wiki.languages.join(' / ')}
                          </span>
                        )}
                        {wiki.bpm && (
                          <span className="tabular-nums">
                            <span className="text-[var(--am-text-muted)]">BPM：</span>
                            {wiki.bpm}
                          </span>
                        )}
                      </div>
                    )}
                    {wiki.awards.length > 0 && (
                      <div className="flex items-start gap-1.5 text-[var(--am-text-secondary)]">
                        <Award className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0 mt-0.5" />
                        <span>{wiki.awards.join(' · ')}</span>
                      </div>
                    )}
                    {wiki.entertainments.length > 0 && (
                      <div className="flex items-start gap-1.5 text-[var(--am-text-secondary)]">
                        <Film className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0 mt-0.5" />
                        <span>{wiki.entertainments.join(' · ')}</span>
                      </div>
                    )}
                    {wiki.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Tag className="w-3 h-3 text-[var(--am-text-muted)] shrink-0" />
                        {wiki.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-full bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] text-[11px] text-[var(--am-text-secondary)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
          </div>
        </SmoothHeight>
      </div>
    </div>
  )
}
