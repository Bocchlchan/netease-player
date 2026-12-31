import { useMemo, useState } from 'react'
import {
  ChevronRight,
  Disc3,
  Play,
  RefreshCw,
  SkipForward,
  ThumbsDown,
} from '../icons'
import {
  FM_MODES,
  getSongArtists,
  getSongCover,
  type PersonalFmModeId,
  type Song,
} from '../api/netease'
import {
  formatRoamDuration,
  formatTrackClock,
  resolveTrackDurationSec,
  type BackgroundFmRunMode,
} from '../core/backgroundFm'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { useBackgroundFmStore } from '../store/backgroundFmStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { CustomSelect, type CustomSelectOption } from './CustomSelect'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothImage } from './SmoothImage'
import { Switch } from './Switch'

type RoamListTab = 'queue' | 'recent'

interface BackgroundFmSettingsProps {
  isLoggedIn: boolean
  closeToTray?: boolean
  onOpenLogin?: () => void
  onEnableCloseToTray?: () => void
}

export function BackgroundFmSettings({
  isLoggedIn,
  closeToTray,
  onOpenLogin,
  onEnableCloseToTray,
}: BackgroundFmSettingsProps) {
  const enabled = useBackgroundFmStore((s) => s.enabled)
  const fmMode = useBackgroundFmStore((s) => s.fmMode)
  const runMode = useBackgroundFmStore((s) => s.runMode)
  const status = useBackgroundFmStore((s) => s.status)
  const currentSong = useBackgroundFmStore((s) => s.currentSong)
  const queue = useBackgroundFmStore((s) => s.queue)
  const elapsedSec = useBackgroundFmStore((s) => s.elapsedSec)
  const durationSec = useBackgroundFmStore((s) => s.durationSec)
  const todaySeconds = useBackgroundFmStore((s) => s.todaySeconds)
  const todaySongs = useBackgroundFmStore((s) => s.todaySongs)
  const sessionSeconds = useBackgroundFmStore((s) => s.sessionSeconds)
  const sessionSongs = useBackgroundFmStore((s) => s.sessionSongs)
  const recentRoamed = useBackgroundFmStore((s) => s.recentRoamed)
  const errorMessage = useBackgroundFmStore((s) => s.errorMessage)
  const { setEnabled, setFmMode, setRunMode, skipNext, trashCurrent, refreshQueue, retryNow } =
    useBackgroundFmStore.getState()
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)

  const [busyAction, setBusyAction] = useState<'skip' | 'trash' | 'refresh' | 'retry' | null>(null)
  const [listTab, setListTab] = useState<RoamListTab>('queue')

  const activeMode = FM_MODES.find((item) => item.id === fmMode) ?? FM_MODES[0]
  const modeOptions = useMemo<CustomSelectOption<PersonalFmModeId>[]>(
    () => FM_MODES.map((item) => ({ value: item.id, label: item.label })),
    [],
  )

  const liveCurrentSec = currentSong ? Math.floor(elapsedSec) : 0
  const liveTodaySeconds = todaySeconds + liveCurrentSec
  const liveSessionSeconds = sessionSeconds + liveCurrentSec
  const remainingSec = Math.max(0, Math.ceil(durationSec - elapsedSec))

  const handleToggleEnabled = () => {
    const next = !enabled
    setEnabled(next)
    if (next) {
      showToastMessage(isLoggedIn ? '已开启静音漫游' : '已开启静音漫游，登录后自动运行')
    } else {
      showToastMessage('已关闭静音漫游')
    }
  }

  const handleSelectRunMode = (mode: BackgroundFmRunMode) => {
    setRunMode(mode)
    showToastMessage(
      mode === 'always' ? '已设为始终后台运行' : '已设为仅在窗口后台时运行',
    )
  }

  const handleSelectFmMode = (mode: PersonalFmModeId) => {
    const label = FM_MODES.find((item) => item.id === mode)?.label ?? mode
    setFmMode(mode)
    showToastMessage(`已切换至「${label}」`)
  }

  const handlePlayInMain = (song: Song) => {
    void usePlayerStore.getState().playSong(song, [song])
    showToastMessage(`正在播放《${formatDisplaySongName(song.name, autoUncensorLyricEnabled)}》`)
  }

  const handleSkipNext = async () => {
    if (busyAction) return
    setBusyAction('skip')
    try {
      await skipNext()
    } finally {
      setBusyAction(null)
    }
  }

  const handleTrashCurrent = async () => {
    if (busyAction || !currentSong) return
    const songName = formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)
    setBusyAction('trash')
    try {
      const ok = await trashCurrent()
      showToastMessage(ok ? `已不喜欢《${songName}》` : `已跳过《${songName}》`)
    } finally {
      setBusyAction(null)
    }
  }

  const handleRefreshQueue = async () => {
    if (busyAction) return
    setBusyAction('refresh')
    try {
      await refreshQueue()
      showToastMessage('已更新待播曲目')
    } finally {
      setBusyAction(null)
    }
  }

  const handleRetryNow = async () => {
    if (busyAction) return
    setBusyAction('retry')
    try {
      await retryNow()
    } finally {
      setBusyAction(null)
    }
  }

  const eyebrowLabel = (() => {
    switch (status) {
      case 'roaming':
        return `静音漫游 · ${activeMode.label}`
      case 'loading':
        return `正在载入 · ${activeMode.label}`
      case 'paused_foreground':
        return '已暂停'
      case 'need_login':
        return '未登录'
      case 'error':
        return '连接中断'
      default:
        return '静音漫游'
    }
  })()

  const emptyHeadline = (() => {
    switch (status) {
      case 'loading':
        return `正在载入「${activeMode.label}」`
      case 'paused_foreground':
        return '窗口处于前台，已暂停'
      case 'need_login':
        return '需要登录网易云账号'
      case 'error':
        return '无法获取漫游曲目'
      default:
        return '未开启后台漫游'
    }
  })()

  const emptySubtitle = (() => {
    switch (status) {
      case 'loading':
        return '正在准备下一组私人漫游曲目'
      case 'paused_foreground':
        return '最小化、隐藏至托盘或切换至其他应用后自动继续'
      case 'need_login':
        return '登录后即可在后台静默记录收听时长'
      case 'error':
        return errorMessage || '网络异常，将自动重试'
      default:
        return '开启下方开关后，程序会在后台静默运行，不影响主播放器'
    }
  })()

  const showList = enabled || queue.length > 0 || recentRoamed.length > 0
  const albumName = currentSong ? currentSong.al?.name ?? currentSong.album?.name ?? '' : ''

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
        <div className="p-5 flex items-center gap-5">
          {currentSong ? (
            <button
              type="button"
              onClick={() => handlePlayInMain(currentSong)}
              title="在主播放器中播放"
              aria-label="在主播放器中播放当前漫游曲目"
              className="group relative w-[92px] h-[92px] rounded-[10px] overflow-hidden shrink-0 bg-[var(--am-bg-surface)] border border-[var(--am-border)] shadow-[0_10px_28px_rgba(0,0,0,0.28)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)]"
            >
              <SmoothImage
                src={getSongCover(currentSong, '300y300')}
                alt={currentSong.name}
                priority="high"
                thumbSize={240}
                wrapperClassName="w-full h-full"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center"
              >
                <Play className="w-7 h-7 text-white fill-current drop-shadow-sm translate-x-[1px]" />
              </span>
            </button>
          ) : (
            <div className="w-[92px] h-[92px] rounded-[10px] shrink-0 bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] flex items-center justify-center text-[var(--am-text-faint)]">
              <Disc3 className="w-9 h-9 opacity-45" />
            </div>
          )}

          <div className="min-w-0 flex-1 min-h-[92px] flex flex-col justify-between py-0.5">
            <div className="flex items-start justify-between gap-4 min-w-0">
              <div className="min-w-0 flex-1">
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-[var(--am-text-muted)]"
                >
                  <span
                    aria-hidden="true"
                    className={`w-[5px] h-[5px] rounded-full shrink-0 ${
                      status === 'roaming'
                        ? 'bg-[var(--am-accent)]'
                        : 'bg-[var(--am-text-faint)] opacity-70'
                    }`}
                  />
                  <span className="truncate">{eyebrowLabel}</span>
                </div>

                {currentSong ? (
                  <>
                    <h3 className="mt-1 text-[18px] font-semibold tracking-[-0.018em] leading-snug text-[var(--am-text-primary)] truncate">
                      {formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)}
                    </h3>
                    <p className="text-[13px] text-[var(--am-text-muted)] truncate leading-snug mt-0.5">
                      {getSongArtists(currentSong)}
                      {albumName ? ` — ${albumName}` : ''}
                    </p>
                  </>
                ) : (
                  <>
                    <h3 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] leading-snug text-[var(--am-text-primary)] truncate">
                      {emptyHeadline}
                    </h3>
                    <p className="text-[12.5px] text-[var(--am-text-muted)] truncate leading-snug mt-0.5">
                      {emptySubtitle}
                    </p>
                  </>
                )}
              </div>

              <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                {currentSong && (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePlayInMain(currentSong)}
                      title="在主播放器中播放"
                      aria-label="在主播放器中播放"
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition-colors"
                    >
                      <Play className="w-[15px] h-[15px] fill-current translate-x-[0.5px]" />
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleSkipNext()}
                      title="下一首"
                      aria-label="下一首漫游"
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition-colors disabled:opacity-40"
                    >
                      <SkipForward className="w-[15px] h-[15px]" />
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTrashCurrent()}
                      title="不喜欢并跳过"
                      aria-label="不喜欢当前漫游歌曲"
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition-colors disabled:opacity-40"
                    >
                      <ThumbsDown className="w-[14px] h-[14px]" />
                    </button>
                  </>
                )}
                {!currentSong && status === 'need_login' && onOpenLogin && (
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="h-7 px-3.5 rounded-full bg-[var(--am-accent)] hover:brightness-110 text-[12px] font-medium text-[var(--am-accent-fg)] am-press cursor-pointer transition"
                  >
                    登录
                  </button>
                )}
                {!currentSong && status === 'error' && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleRetryNow()}
                    className="h-7 px-3 rounded-full text-[12px] font-medium text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition disabled:opacity-40"
                  >
                    重试
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2.5">
              {currentSong ? (
                <>
                  <progress
                    className="am-roam-progress w-full h-[3px] block"
                    max={Math.max(1, durationSec)}
                    value={Math.min(durationSec, Math.floor(elapsedSec))}
                    aria-label="当前后台漫游进度"
                  />
                  <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-[var(--am-text-faint)] leading-none">
                    <span>{formatTrackClock(elapsedSec)}</span>
                    <span>-{formatTrackClock(remainingSec)}</span>
                  </div>
                </>
              ) : status === 'loading' ? (
                <progress
                  className="am-roam-progress w-full h-[3px] block"
                  aria-label="正在载入漫游曲目"
                />
              ) : (
                <div className="h-[3px] w-full rounded-full bg-[var(--am-border-subtle)]" />
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-2.5 border-t border-[var(--am-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--am-text-muted)] tabular-nums">
          <span>
            今日 {formatRoamDuration(liveTodaySeconds)} · 已完播 {todaySongs} 首
          </span>
          <span>
            本次运行 {formatRoamDuration(liveSessionSeconds)}
            {sessionSongs > 0 ? ` · ${sessionSongs} 首` : ''}
          </span>
        </div>
      </section>

      <div className="space-y-2">
        <h3 className="px-1 text-[11px] font-semibold tracking-wide text-[var(--am-text-muted)]">
          偏好
        </h3>
        <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] divide-y divide-[var(--am-border-subtle)]">
          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-[1_1_13rem]">
              <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
                静音漫游
              </div>
              <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
                后台静默记录收听时长，不影响主播放器
              </div>
            </div>
            <Switch
              checked={enabled}
              label="后台静音漫游"
              onToggle={handleToggleEnabled}
            />
          </div>

          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-[1_1_13rem]">
              <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
                运行方式
              </div>
              <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
                {runMode === 'always'
                  ? '程序运行或驻留托盘时保持漫游'
                  : '仅在窗口最小化或切至后台时运行'}
              </div>
            </div>
            <SegmentedTabs<BackgroundFmRunMode>
              items={[
                { value: 'always', label: '始终运行' },
                { value: 'backgroundOnly', label: '仅后台时' },
              ]}
              value={runMode}
              onChange={handleSelectRunMode}
              size="sm"
              ariaLabel="后台漫游运行方式"
            />
          </div>

          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-[1_1_13rem]">
              <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
                漫游频道
              </div>
              <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
                {activeMode.desc}
              </div>
            </div>
            <CustomSelect<PersonalFmModeId>
              value={fmMode}
              options={modeOptions}
              onChange={handleSelectFmMode}
              ariaLabel="漫游频道"
              className="w-36"
              menuMinWidth={168}
              align="right"
            />
          </div>

          {closeToTray === false && onEnableCloseToTray && (
            <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-[1_1_13rem]">
                <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
                  关闭窗口时
                </div>
                <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
                  设为最小化到托盘后，关闭窗口仍可继续漫游
                </div>
              </div>
              <button
                type="button"
                onClick={onEnableCloseToTray}
                className="text-[12px] font-medium text-[var(--am-accent)] hover:underline cursor-pointer shrink-0"
              >
                最小化到托盘
              </button>
            </div>
          )}
        </div>
      </div>

      {showList && (
        <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-5 py-3 flex items-center justify-between gap-3 border-b border-[var(--am-border-subtle)]">
            <div className="flex items-center gap-5" role="tablist" aria-label="漫游曲目列表">
              <button
                type="button"
                role="tab"
                aria-selected={listTab === 'queue'}
                onClick={() => setListTab('queue')}
                className={`text-[12.5px] cursor-pointer transition-colors ${
                  listTab === 'queue'
                    ? 'font-semibold text-[var(--am-text-primary)]'
                    : 'font-medium text-[var(--am-text-muted)] hover:text-[var(--am-text-secondary)]'
                }`}
              >
                接下来
                {queue.length > 0 && (
                  <span className="ml-1.5 text-[11px] font-normal tabular-nums text-[var(--am-text-faint)]">
                    {queue.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === 'recent'}
                onClick={() => setListTab('recent')}
                className={`text-[12.5px] cursor-pointer transition-colors ${
                  listTab === 'recent'
                    ? 'font-semibold text-[var(--am-text-primary)]'
                    : 'font-medium text-[var(--am-text-muted)] hover:text-[var(--am-text-secondary)]'
                }`}
              >
                最近记录
                {recentRoamed.length > 0 && (
                  <span className="ml-1.5 text-[11px] font-normal tabular-nums text-[var(--am-text-faint)]">
                    {recentRoamed.length}
                  </span>
                )}
              </button>
            </div>

            {enabled && isLoggedIn && listTab === 'queue' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleRefreshQueue()}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer transition-colors disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
                <span>换一批</span>
              </button>
            )}
          </div>

          {listTab === 'queue' ? (
            queue.length > 0 ? (
              <div className="py-1">
                {queue.slice(0, 5).map((song, idx) => (
                  <div key={song.id}>
                    {idx > 0 && <div className="ml-[68px] mr-5 h-px bg-[var(--am-border-subtle)]" />}
                    <button
                      type="button"
                      onClick={() => handlePlayInMain(song)}
                      className="group w-full px-5 h-[52px] flex items-center gap-3 text-left hover:bg-[var(--am-bg-surface)] transition-colors cursor-pointer"
                    >
                      <div className="relative w-9 h-9 rounded-[6px] overflow-hidden shrink-0 border border-[var(--am-border-subtle)] bg-[var(--am-bg-surface)]">
                        <SmoothImage
                          src={getSongCover(song, '100y100')}
                          alt={song.name}
                          thumbSize={80}
                          wrapperClassName="w-full h-full"
                          className="w-full h-full object-cover"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                        >
                          <Play className="w-3.5 h-3.5 text-white fill-current translate-x-[0.5px]" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate leading-tight">
                          {formatDisplaySongName(song.name, autoUncensorLyricEnabled)}
                        </div>
                        <div className="text-[11.5px] text-[var(--am-text-muted)] truncate leading-tight mt-0.5">
                          {getSongArtists(song)}
                        </div>
                      </div>
                      <span className="text-[12px] tabular-nums text-[var(--am-text-faint)] shrink-0">
                        {formatTrackClock(resolveTrackDurationSec(song))}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-7 text-center text-[12px] text-[var(--am-text-faint)]">
                暂无待播曲目
              </div>
            )
          ) : recentRoamed.length > 0 ? (
            <div className="py-1">
              {recentRoamed.slice(0, 8).map((item, idx) => (
                <div key={`${item.song.id}-${item.finishedAt}`}>
                  {idx > 0 && <div className="ml-[68px] mr-5 h-px bg-[var(--am-border-subtle)]" />}
                  <button
                    type="button"
                    onClick={() => handlePlayInMain(item.song)}
                    className="group w-full px-5 h-[52px] flex items-center gap-3 text-left hover:bg-[var(--am-bg-surface)] transition-colors cursor-pointer"
                  >
                    <div className="relative w-9 h-9 rounded-[6px] overflow-hidden shrink-0 border border-[var(--am-border-subtle)] bg-[var(--am-bg-surface)]">
                      <SmoothImage
                        src={getSongCover(item.song, '100y100')}
                        alt={item.song.name}
                        thumbSize={80}
                        wrapperClassName="w-full h-full"
                        className="w-full h-full object-cover"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >
                        <Play className="w-3.5 h-3.5 text-white fill-current translate-x-[0.5px]" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate leading-tight">
                        {formatDisplaySongName(item.song.name, autoUncensorLyricEnabled)}
                      </div>
                      <div className="text-[11.5px] text-[var(--am-text-muted)] truncate leading-tight mt-0.5">
                        {getSongArtists(item.song)}
                      </div>
                    </div>
                    <span
                      title="已记录收听时长"
                      className="text-[12px] tabular-nums text-[var(--am-text-faint)] shrink-0"
                    >
                      {formatTrackClock(item.reportedSec)}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-5 py-7 text-center text-[12px] text-[var(--am-text-faint)]">
              暂无已记录曲目
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function BackgroundFmGeneralRow({
  isLoggedIn,
  onOpenDetails,
}: {
  isLoggedIn: boolean
  onOpenDetails: () => void
}) {
  const enabled = useBackgroundFmStore((s) => s.enabled)
  const status = useBackgroundFmStore((s) => s.status)
  const currentSong = useBackgroundFmStore((s) => s.currentSong)
  const todaySeconds = useBackgroundFmStore((s) => s.todaySeconds)
  const elapsedSec = useBackgroundFmStore((s) => s.elapsedSec)
  const setEnabled = useBackgroundFmStore((s) => s.setEnabled)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)

  const liveTodaySeconds = todaySeconds + (currentSong ? Math.floor(elapsedSec) : 0)

  const description = (() => {
    if (!enabled) {
      return '后台静默记录私人漫游时长，不影响主播放器'
    }
    if (status === 'need_login') return '登录后自动开始静音漫游'
    if (currentSong) {
      const songTitle = formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)
      const prefix = status === 'paused_foreground' ? '已暂停 · ' : ''
      const statsSuffix =
        liveTodaySeconds > 0 ? ` · 今日 ${formatRoamDuration(liveTodaySeconds)}` : ''
      return `${prefix}${songTitle} — ${getSongArtists(currentSong)}${statsSuffix}`
    }
    if (status === 'paused_foreground') return '切至后台或托盘时自动继续'
    if (status === 'loading') return '正在载入漫游曲目...'
    if (status === 'error') return '连接中断，正在自动重试'
    return '静音漫游运行中'
  })()

  return (
    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_13rem]">
        <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
          后台静音漫游
        </div>
        <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug truncate">
          {description}
        </div>
      </div>
      <div className="min-w-0 max-w-full flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onOpenDetails}
          className="text-[12px] font-medium text-[var(--am-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
        >
          <span>详情</span>
          <ChevronRight className="w-3 h-3" />
        </button>
        <Switch
          checked={enabled}
          label="后台静音漫游"
          onToggle={() => {
            const next = !enabled
            setEnabled(next)
            showToastMessage(
              next
                ? isLoggedIn
                  ? '已开启静音漫游'
                  : '已开启静音漫游，登录后自动运行'
                : '已关闭静音漫游',
            )
          }}
        />
      </div>
    </div>
  )
}
