import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  BookmarkPlus,
  Clock,
  GripVertical,
  HeartPulse,
  ListMusic,
  Trash2,
  X,
} from '../icons'
import {
  createPlaylist,
  getSongArtistList,
  getSongCover,
  getSongDurationMs,
  manipulatePlaylistTracks,
  type UserProfile,
} from '../api/netease'
import { scheduleLookaheadPrefetch } from '../core/imageLoader'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { useWasapiPlayback } from '../store/audioPrefsStore'
import { openCopyMenu } from '../store/contextMenuStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothImage } from './SmoothImage'

interface QueueDrawerProps {
  open: boolean
  user?: UserProfile | null
  onClose: () => void
  onRequireLogin?: () => void
  onPlaylistCreated?: () => void
}

const QUEUE_ROW_HEIGHT = 58
const QUEUE_OVERSCAN = 6
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2]
const TIMER_MINUTES = [15, 30, 45, 60]

function formatTrackDuration(ms?: number) {
  if (!ms || !Number.isFinite(ms)) return '--:--'
  const totalSec = Math.floor(ms / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function QueueDrawer({
  open,
  user,
  onClose,
  onRequireLogin,
  onPlaylistCreated,
}: QueueDrawerProps) {
  const queue = usePlayerStore((s) => s.queue)
  const currentIndex = usePlayerStore((s) => s.currentIndex)
  const currentSong = usePlayerStore((s) => s.currentSong)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isHeartbeatMode = usePlayerStore((s) => s.isHeartbeatMode)
  const automixEnabled = usePlayerStore((s) => s.automixEnabled)
  const isAutomixing = usePlayerStore((s) => s.isAutomixing)
  const wasapi = useWasapiPlayback()
  const mixLabel = wasapi ? '预加载' : 'AutoMix'
  const rate = usePlayerStore((s) => s.playbackRate)
  const playbackRate = wasapi ? 1 : rate
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode)
  const sleepTimerEndAt = usePlayerStore((s) => s.sleepTimerEndAt)
  const {
    setAutomixEnabled,
    setPlaybackRate,
    setSleepTimerMinutes,
    setSleepTimerAfterTrack,
    clearSleepTimer,
    playSong,
    reorderQueue,
    removeFromQueue,
    clearQueue,
  } = usePlayerStore.getState()

  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const shouldVirtualize = queue.length > 60
  const [range, setRange] = useState({ start: 0, end: 40 })
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)
  const [showTimerMenu, setShowTimerMenu] = useState(false)
  const timerMenu = useAnimatedPresence(showTimerMenu, 150)
  const [showSaveForm, setShowSaveForm] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [savingPlaylist, setSavingPlaylist] = useState(false)
  const [nowTick, setNowTick] = useState(() => Date.now())

  useEffect(() => {
    if (sleepTimerMode !== 'countdown' || !sleepTimerEndAt) return
    const id = window.setInterval(() => setNowTick(Date.now()), 15000)
    return () => window.clearInterval(id)
  }, [sleepTimerMode, sleepTimerEndAt])

  useEffect(() => {
    if (open) {
      const mountId = window.requestAnimationFrame(() => {
        setMounted(true)
        window.requestAnimationFrame(() => setVisible(true))
      })
      return () => window.cancelAnimationFrame(mountId)
    }

    const hideId = window.requestAnimationFrame(() => {
      setVisible(false)
      setShowTimerMenu(false)
      setShowSaveForm(false)
    })
    const timer = window.setTimeout(() => setMounted(false), 280)
    return () => {
      window.cancelAnimationFrame(hideId)
      window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    if (!visible || currentIndex < 0) return
    const timer = window.setTimeout(() => {
      const scroller = scrollRef.current
      if (!scroller) return
      const targetTop = Math.max(0, currentIndex * QUEUE_ROW_HEIGHT - scroller.clientHeight * 0.4)
      scroller.scrollTo({ top: targetTop, behavior: 'smooth' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [visible, currentIndex])

  useEffect(() => {
    if (!mounted || !shouldVirtualize) return
    const scroller = scrollRef.current
    if (!scroller) return

    let rafId = 0
    const updateRange = () => {
      rafId = 0
      const top = scroller.scrollTop
      const vpH = scroller.clientHeight
      const nextStart = Math.max(0, Math.floor(top / QUEUE_ROW_HEIGHT) - QUEUE_OVERSCAN)
      const nextEnd = Math.min(queue.length, Math.ceil((top + vpH) / QUEUE_ROW_HEIGHT) + QUEUE_OVERSCAN)
      setRange((prev) =>
        prev.start === nextStart && prev.end === nextEnd ? prev : { start: nextStart, end: nextEnd },
      )
    }

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateRange)
    }

    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    ro?.observe(scroller)

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      scroller.removeEventListener('scroll', schedule)
      ro?.disconnect()
    }
  }, [mounted, shouldVirtualize, queue.length])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const startIdx = shouldVirtualize ? Math.min(range.start, queue.length) : 0
  const endIdx = shouldVirtualize ? Math.min(Math.max(startIdx, range.end), queue.length) : queue.length

  useEffect(() => {
    if (!mounted || !shouldVirtualize) return
    return scheduleLookaheadPrefetch(
      queue.length,
      startIdx,
      endIdx,
      (i) => getSongCover(queue[i], '80y80'),
      96,
      16,
      6,
      100,
    )
  }, [mounted, shouldVirtualize, queue, startIdx, endIdx])

  if (!mounted) return null

  const visibleQueue = shouldVirtualize ? queue.slice(startIdx, endIdx) : queue
  const remainMins =
    sleepTimerMode === 'countdown' && sleepTimerEndAt
      ? Math.max(1, Math.ceil((sleepTimerEndAt - nowTick) / 60000))
      : null

  const handleCycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate)
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]
    setPlaybackRate(next)
    showToastMessage(`播放倍速已切换为 ${next}x`)
  }

  const handleSaveAsPlaylist = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingPlaylist) return
    if (!user) {
      onRequireLogin?.()
      return
    }
    const name = saveName.trim()
    if (!name) return
    const validIds = queue.map((s) => s.id).filter((id) => id > 0)
    if (validIds.length === 0) {
      showToastMessage('当前队列没有可保存的在线歌曲')
      return
    }
    setSavingPlaylist(true)
    try {
      const created = await createPlaylist(name)
      if (!created?.id) throw new Error('创建歌单失败')
      await manipulatePlaylistTracks('add', created.id, validIds.slice(0, 200))
      setSaveName('')
      setShowSaveForm(false)
      onPlaylistCreated?.()
      showToastMessage(`已保存为歌单《${name}》`)
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin?.()
      } else {
        showToastMessage(err instanceof Error ? err.message : '保存歌单失败')
      }
    } finally {
      setSavingPlaylist(false)
    }
  }

  return (
    <div
      className={`fixed inset-0 top-[var(--am-player-height)] z-40 flex justify-end transition-opacity duration-250 ease-out ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div onClick={onClose} className="absolute inset-0 bg-black/35" />
      <aside
        className={`relative z-10 w-[356px] max-w-[90vw] h-full bg-[var(--am-bg-drawer)] border-l border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="px-4 py-3 border-b border-[var(--am-border-subtle)] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)] tracking-tight">
                当前播放
              </h2>
              <span className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
                {queue.length}
              </span>
              {isHeartbeatMode && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--am-accent)] shrink-0">
                  <HeartPulse className="w-3 h-3" />
                  心动模式
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {queue.length > 0 && (
                <button
                  onClick={clearQueue}
                  title="清空播放列表"
                  className="h-7 px-2 rounded-none inline-flex items-center gap-1 text-[11px] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>清空</span>
                </button>
              )}
              <button
                onClick={onClose}
                title="关闭 (Esc)"
                className="w-7 h-7 rounded-none inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-1.5 relative">
            <div className="flex items-center gap-1 flex-wrap">
              <button
                onClick={() => setAutomixEnabled(!automixEnabled)}
                title={`${mixLabel} · 点击${automixEnabled ? '关闭' : '开启'}`}
                className={`h-6 px-2 rounded-none inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition ${
                  automixEnabled
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]'
                    : 'bg-[var(--am-bg-surface)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)]'
                }`}
              >
                <AudioLines className={`w-3 h-3 ${isAutomixing ? 'animate-pulse' : ''}`} />
                <span>{mixLabel}</span>
              </button>

              <button
                onClick={handleCycleSpeed}
                disabled={wasapi}
                title={wasapi ? '当前使用 WASAPI 输出，暂不支持倍速' : '切换播放倍速'}
                className={`h-6 px-2 rounded-none inline-flex items-center text-[11px] font-medium tabular-nums am-press cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition ${
                  playbackRate !== 1
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]'
                    : 'bg-[var(--am-bg-surface)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)]'
                }`}
              >
                {playbackRate}x
              </button>

              <div className="relative">
                <button
                  onClick={() => setShowTimerMenu((v) => !v)}
                  title="定时关闭"
                  className={`h-6 px-2 rounded-none inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition ${
                    sleepTimerMode !== 'off'
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)]'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  <span>
                    {sleepTimerMode === 'afterTrack'
                      ? '播完暂停'
                      : remainMins !== null
                        ? `${remainMins}m`
                        : '定时'}
                  </span>
                </button>
                {timerMenu.rendered && (
                  <div
                    className={`am-shell-sm overflow-hidden absolute left-0 top-full mt-1.5 z-30 w-40 py-1.5 bg-[var(--am-bg-popover)] ${
                      timerMenu.closing ? 'am-popover-exit' : 'am-popover-enter'
                    }`}
                  >
                    <button
                      onClick={() => {
                        clearSleepTimer()
                        setShowTimerMenu(false)
                        showToastMessage('已关闭定时停止')
                      }}
                      className={`w-full px-3.5 py-1.5 rounded-none text-left text-xs cursor-pointer transition ${
                        sleepTimerMode === 'off'
                          ? 'text-[var(--am-accent)] font-semibold bg-[rgba(var(--am-accent-rgb),0.10)] border-l-2 border-[var(--am-accent)]'
                          : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] border-l-2 border-transparent'
                      }`}
                    >
                      关闭定时
                    </button>
                    <button
                      onClick={() => {
                        setSleepTimerAfterTrack()
                        setShowTimerMenu(false)
                        showToastMessage('已设置播完当前歌曲后暂停')
                      }}
                      className={`w-full px-3.5 py-1.5 rounded-none text-left text-xs cursor-pointer transition ${
                        sleepTimerMode === 'afterTrack'
                          ? 'text-[var(--am-accent)] font-semibold bg-[rgba(var(--am-accent-rgb),0.10)] border-l-2 border-[var(--am-accent)]'
                          : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] border-l-2 border-transparent'
                      }`}
                    >
                      播完当前歌曲
                    </button>
                    {TIMER_MINUTES.map((mins) => (
                      <button
                        key={mins}
                        onClick={() => {
                          setSleepTimerMinutes(mins)
                          setNowTick(Date.now())
                          setShowTimerMenu(false)
                          showToastMessage(`已设置 ${mins} 分钟后暂停播放`)
                        }}
                        className="w-full px-3.5 py-1.5 rounded-none text-left text-xs text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] border-l-2 border-transparent cursor-pointer transition"
                      >
                        {mins} 分钟后
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {queue.length > 0 && (
              <button
                onClick={() => {
                  if (!user) {
                    onRequireLogin?.()
                    return
                  }
                  setShowSaveForm((v) => !v)
                }}
                title="将当前队列保存为新歌单"
                className="h-6 px-2 rounded-none inline-flex items-center gap-1 text-[11px] font-medium bg-[var(--am-bg-surface)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer transition shrink-0"
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>存为歌单</span>
              </button>
            )}
          </div>

          {showSaveForm && (
            <form onSubmit={(e) => void handleSaveAsPlaylist(e)} className="flex items-center gap-1.5">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="输入新歌单名称..."
                maxLength={40}
                className="flex-1 h-7 bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] rounded-none px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingPlaylist || !saveName.trim()}
                className="h-7 px-2.5 rounded-none bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingPlaylist ? '...' : '保存'}
              </button>
            </form>
          )}
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto no-scrollbar pb-6 am-fade-y-tight">
          {queue.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-[var(--am-text-faint)] text-xs gap-2.5 pb-12">
              <ListMusic className="w-9 h-9 opacity-60" />
              <span>当前播放列表为空</span>
            </div>
          ) : (
            <div
              style={
                shouldVirtualize ? { height: queue.length * QUEUE_ROW_HEIGHT, position: 'relative' } : undefined
              }
            >
              <div
                style={
                  shouldVirtualize
                    ? {
                        transform: `translate3d(0, ${startIdx * QUEUE_ROW_HEIGHT}px, 0)`,
                        willChange: 'transform',
                      }
                    : undefined
                }
              >
                {visibleQueue.map((song, localIdx) => {
                  const idx = startIdx + localIdx
                  const isActive = idx === currentIndex && currentSong?.id === song.id
                  const cover = getSongCover(song, '80y80')
                  const artists = getSongArtistList(song)
                    .map((a) => a.name)
                    .filter(Boolean)
                    .join(' / ')
                  const durationMs = getSongDurationMs(song)

                  return (
                    <div
                      key={`${song.id}-${idx}`}
                      draggable
                      onDragStart={(e) => {
                        setDragFromIdx(idx)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (dragFromIdx !== null && dragOverIdx !== idx) {
                          setDragOverIdx(idx)
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragFromIdx !== null && dragFromIdx !== idx) {
                          reorderQueue(dragFromIdx, idx)
                        }
                        setDragFromIdx(null)
                        setDragOverIdx(null)
                      }}
                      onDragEnd={() => {
                        setDragFromIdx(null)
                        setDragOverIdx(null)
                      }}
                      onClick={() => void playSong(song, queue, { queueIndex: idx })}
                      className={`group h-[58px] flex items-center gap-2 px-3 rounded-none border-b border-[var(--am-border-subtle)]/60 border-l-2 cursor-pointer transition-colors duration-150 ${
                        dragOverIdx === idx && dragFromIdx !== idx
                          ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.12)]'
                          : isActive
                            ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.10)]'
                            : 'border-l-transparent hover:bg-[var(--am-bg-surface-hover)]'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-[var(--am-text-faint)] opacity-0 group-hover:opacity-70 shrink-0 cursor-grab" />
                      <div className="relative w-10 h-10 rounded-[4px] overflow-hidden shrink-0 bg-[var(--am-bg-surface)]">
                        {cover ? (
                          <SmoothImage
                            src={cover}
                            alt={song.name}
                            thumbSize={96}
                            wrapperClassName="w-full h-full"
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                        {isActive && (
                          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                            <span className="flex items-end gap-[2px] h-3">
                              <span
                                className={`w-[2.5px] rounded-full bg-[var(--am-accent)] ${
                                  isPlaying ? 'am-eq-bar-1' : 'h-1.5'
                                }`}
                              />
                              <span
                                className={`w-[2.5px] rounded-full bg-[var(--am-accent)] ${
                                  isPlaying ? 'am-eq-bar-2' : 'h-2.5'
                                }`}
                              />
                              <span
                                className={`w-[2.5px] rounded-full bg-[var(--am-accent)] ${
                                  isPlaying ? 'am-eq-bar-3' : 'h-1'
                                }`}
                              />
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div
                          onContextMenu={(e) => {
                            const displayName = formatDisplaySongName(song.name, autoUncensorLyricEnabled)
                            openCopyMenu(e, [
                              { label: '复制歌名', value: displayName, toastLabel: '歌名' },
                              ...(artists
                                ? [
                                    {
                                      label: '复制歌名 - 歌手',
                                      value: `${displayName} - ${artists}`,
                                      toastLabel: '歌曲信息',
                                    },
                                  ]
                                : []),
                            ])
                          }}
                          className={`text-[13px] font-medium truncate ${
                            isActive ? 'text-[var(--am-accent)]' : 'text-[var(--am-text-primary)]'
                          }`}
                        >
                          {formatDisplaySongName(song.name, autoUncensorLyricEnabled)}
                        </div>
                        <div
                          onContextMenu={(e) => {
                            if (artists) {
                              openCopyMenu(e, [{ label: '复制歌手名', value: artists, toastLabel: '歌手' }])
                            }
                          }}
                          className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5"
                        >
                          {artists || '未知歌手'}
                        </div>
                      </div>

                      <div className="flex items-center shrink-0">
                        <span className="text-[11px] text-[var(--am-text-faint)] tabular-nums group-hover:hidden">
                          {formatTrackDuration(durationMs)}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            removeFromQueue(idx)
                          }}
                          title="从播放列表移除"
                          className="hidden group-hover:inline-flex w-6 h-6 rounded-none items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
