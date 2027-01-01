import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SlidersHorizontal,
  SkipBack,
  SkipForward,
  Users,
  X,
} from '../icons'
import { getSongArtistList, getSongChorus, getSongCover, QUALITY_OPTIONS, type AudioQualityLevel, type Song } from '../api/netease'
import { AUDIO_FX_OPTIONS, getAudioFxBadge } from '../core/audioFx'
import { formatAudioInfo } from '../core/audioInfo'
import { notifyAudioClockSeek } from '../core/audioReactive'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { useAudioEngine } from '../hooks/useAudioEngine'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { useAudioFxStore } from '../store/audioFxStore'
import { useHifiOutput } from '../store/audioPrefsStore'
import { openActionMenu, type ContextMenuEntry } from '../store/contextMenuStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { MarqueeText } from './MarqueeText'
import { MiniPlayer } from './MiniPlayer'
import { SearchBox } from './SearchBox'
import { SmoothImage } from './SmoothImage'
import { TrackSpectrogram } from './TrackSpectrogram'

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function PlaybackTime({ remaining = false }: { remaining?: boolean }) {
  const time = usePlayerStore((s) => remaining ? Math.max(0, s.duration - s.currentTime) : s.currentTime)
  return (remaining ? '-' : '') + formatTime(time)
}

function PlaybackProgress({
  handleSeek,
  onJumpChorus,
}: {
  handleSeek: React.ChangeEventHandler<HTMLInputElement>
  onJumpChorus: (sec: number) => void
}) {
  const currentTime = usePlayerStore((s) => s.currentTime)
  const duration = usePlayerStore((s) => s.duration)
  const currentSongId = usePlayerStore((s) => s.currentSong?.id ?? 0)
  const songChorus = usePlayerStore((s) => s.songChorus)
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  const hasChorus = Boolean(
    songChorus &&
      songChorus.songId === currentSongId &&
      duration > 0 &&
      songChorus.endSec > songChorus.startSec &&
      songChorus.startSec < duration,
  )
  const chorusStartPct = hasChorus
    ? Math.max(0, Math.min(100, (songChorus!.startSec / duration) * 100))
    : 0
  const chorusEndPct = hasChorus
    ? Math.max(chorusStartPct, Math.min(100, (songChorus!.endSec / duration) * 100))
    : 0

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="group/progress absolute left-9 right-0 bottom-0 h-[2px] bg-[var(--am-slider-track)]"
    >
      {hasChorus && (
        <div
          className="absolute top-0 bottom-0 bg-[rgba(var(--am-accent-rgb),0.34)] pointer-events-none"
          style={{
            left: `${chorusStartPct}%`,
            width: `${Math.max(1.5, chorusEndPct - chorusStartPct)}%`,
          }}
        />
      )}
      <div
        className="h-full bg-[var(--am-accent)] transition-all duration-150 relative z-10 pointer-events-none"
        style={{ width: `${progressPct}%` }}
      >
        <span className="absolute right-0 -top-[2px] w-[2px] h-[6px] rounded-full bg-[var(--am-text-primary)]" />
      </div>
      <input
        type="range"
        min={0}
        max={duration || 0}
        step={0.5}
        value={currentTime}
        onChange={handleSeek}
        className="absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
      />
      {hasChorus && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onJumpChorus(songChorus!.startSec)
          }}
          title={`空降副歌（${formatTime(songChorus!.startSec)} - ${formatTime(songChorus!.endSec)}）`}
          style={{ left: `${chorusStartPct}%` }}
          className="group/tick absolute -top-[5px] z-20 -translate-x-1/2 w-3 h-3 inline-flex items-center justify-center cursor-pointer focus:outline-none"
        >
          <span className="w-[2px] h-[4px] group-hover/progress:h-[6px] group-hover/tick:scale-x-125 rounded-full bg-[var(--am-accent)] opacity-75 group-hover/progress:opacity-100 transition-all duration-150" />
        </button>
      )}
    </div>
  )
}

interface TopPlayerBarProps {
  showQueue: boolean
  showTuning: boolean
  onToggleTuning: () => void
  showListenTogether?: boolean
  inListenTogetherRoom?: boolean
  desktopLyricOpen?: boolean
  searchInput: string
  onSearchInputChange: (value: string) => void
  onSearchKeyword: (keyword: string) => void
  onToggleQueue: () => void
  onToggleListenTogether?: () => void
  onToggleDesktopLyric?: () => void
  onToggleLyrics: () => void
  onOpenArtist: (artistId: number) => void
  onOpenAlbum?: (albumId: number) => void
  onOpenPlaylist?: (playlistId: number) => void
  onPlaySong?: (song: Song) => void
  onOpenMemory?: () => void
  onOpenRecognize?: () => void
  miniMode?: boolean
  onToggleMiniMode?: () => void
  isLiked?: boolean
  onToggleLike?: () => void
}

export function PlayerBar({
  showQueue,
  showTuning,
  onToggleTuning,
  showListenTogether = false,
  inListenTogetherRoom = false,
  desktopLyricOpen = false,
  searchInput,
  onSearchInputChange,
  onSearchKeyword,
  onToggleQueue,
  onToggleListenTogether,
  onToggleDesktopLyric,
  onToggleLyrics,
  onOpenArtist,
  onOpenAlbum,
  onOpenPlaylist,
  onPlaySong,
  onOpenMemory,
  onOpenRecognize,
  miniMode = false,
  onToggleMiniMode,
  isLiked = false,
  onToggleLike,
}: TopPlayerBarProps) {
  const [showQualityMenu, setShowQualityMenu] = useState(false)
  const [spectrogramTrack, setSpectrogramTrack] = useState<{
    epoch: number
    qualities: AudioQualityLevel[]
    playback: { url: string; level: string } | null
  } | null>(null)
  const qualityMenu = useAnimatedPresence(showQualityMenu, 160)
  const [isMaximized, setIsMaximized] = useState(false)
  const qualityRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!showQualityMenu) return
    const closeOutside = (e: PointerEvent) => {
      if (!qualityRef.current?.contains(e.target as Node)) setShowQualityMenu(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQualityMenu(false)
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', escape)
    }
  }, [showQualityMenu])

  const currentSong = usePlayerStore((s) => s.currentSong)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const displaySongName = currentSong
    ? formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)
    : 'cTunes'
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isLoadingUrl = usePlayerStore((s) => s.isLoadingUrl)
  const volume = usePlayerStore((s) => s.volume)
  const playMode = usePlayerStore((s) => s.playMode)
  const quality = usePlayerStore((s) => s.quality)
  const actualLevel = usePlayerStore((s) => s.actualLevel)
  const audioInfo = usePlayerStore((s) => s.audioInfo)
  const localAudioUrl = usePlayerStore((s) => (s.currentSong?.id ?? 0) < 0 ? s.audioUrl : null)
  const trackEpoch = usePlayerStore((s) => s.trackEpoch)
  const availableQualities = usePlayerStore((s) => s.availableQualities)
  const songChorus = usePlayerStore((s) => s.songChorus)
  const activeHifi = useHifiOutput()
  const fxMode = useAudioFxStore((s) => s.mode)
  const reverbEnabled = useAudioFxStore((s) => s.reverbEnabled)
  const setFxMode = useAudioFxStore((s) => s.setMode)
  const setReverbEnabled = useAudioFxStore((s) => s.setReverbEnabled)
  const inRoom = useListenTogetherStore((s) => s.inRoom)
  const fxBadge = getAudioFxBadge(fxMode, reverbEnabled)
  const {
    togglePlay,
    nextSong,
    prevSong,
    setVolume,
    setPlayMode,
    setQuality,
    setSongChorus,
    seekManually,
  } = usePlayerStore.getState()

  const currentSongId = currentSong?.id ?? 0
  useEffect(() => {
    if (!currentSongId || currentSongId <= 0) {
      setSongChorus(null)
      return
    }
    let cancelled = false
    void getSongChorus(currentSongId)
      .then((chorus) => {
        if (!cancelled && usePlayerStore.getState().currentSong?.id === currentSongId) {
          setSongChorus(chorus)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [currentSongId, setSongChorus])

  const jumpToChorus = (sec: number) => {
    notifyAudioClockSeek(sec)
    seekManually(sec)
  }

  const {
    deck0Ref,
    deck1Ref,
    handleDeckLoadedMetadata,
    handleDeckPlaying,
    handleDeckCanPlay,
    handleDeckTimeUpdate,
    handleDeckEnded,
    handleDeckError,
    handleDeckStalled,
    handleSeek,
  } = useAudioEngine()

  useEffect(() => {
    const api = window.electronAPI
    if (!api?.windowIsMaximized) return
    void api.windowIsMaximized().then(setIsMaximized)
    return api.onWindowMaximizedChange?.(setIsMaximized)
  }, [])

  const cover = currentSong ? getSongCover(currentSong, '100y100') : ''
  const isLocal = currentSongId < 0
  const actualLabel = QUALITY_OPTIONS.find((q) => q.value === actualLevel)?.shortLabel
  const currentQualityLabel = isLocal
    ? actualLabel ?? audioInfo?.type.toUpperCase() ?? '本地'
    : actualLabel ?? QUALITY_OPTIONS.find((q) => q.value === quality)?.shortLabel ?? '极高'
  const kbpsText = audioInfo && audioInfo.br > 0 ? `${Math.round(audioInfo.br / 1000)}k` : ''
  const audioMetaLine = formatAudioInfo(audioInfo, true)

  return (
    <>
      <audio
        ref={deck0Ref}
        onTimeUpdate={(e) => handleDeckTimeUpdate(0, e.currentTarget)}
        onLoadedMetadata={(e) => handleDeckLoadedMetadata(0, e.currentTarget)}
        onPlaying={() => handleDeckPlaying(0)}
        onCanPlay={(e) => handleDeckCanPlay(0, e.currentTarget)}
        onEnded={() => handleDeckEnded(0)}
        onError={(e) => handleDeckError(0, e.currentTarget)}
        onStalled={(e) => handleDeckStalled(0, e.currentTarget)}
      />
      <audio
        ref={deck1Ref}
        onTimeUpdate={(e) => handleDeckTimeUpdate(1, e.currentTarget)}
        onLoadedMetadata={(e) => handleDeckLoadedMetadata(1, e.currentTarget)}
        onPlaying={() => handleDeckPlaying(1)}
        onCanPlay={(e) => handleDeckCanPlay(1, e.currentTarget)}
        onEnded={() => handleDeckEnded(1)}
        onError={(e) => handleDeckError(1, e.currentTarget)}
        onStalled={(e) => handleDeckStalled(1, e.currentTarget)}
      />
      {miniMode && onToggleMiniMode ? (
        <MiniPlayer isLiked={isLiked} onToggleLike={onToggleLike} onExit={onToggleMiniMode} />
      ) : (
    <header className="am-player-bar grid items-center shrink-0 z-40 app-drag relative transition-colors duration-300 select-none">
      <div
        aria-hidden
        className="absolute inset-0 bg-[var(--am-bg-topbar)] border-b border-[var(--am-border-subtle)] pointer-events-none transition-colors duration-300"
        style={{
          backgroundImage:
            'linear-gradient(90deg, rgba(var(--am-ambient-rgb), var(--am-ambient-opacity)) 0%, var(--am-header-end) 50%)',
        }}
      />

      <div className="am-player-controls relative z-20 justify-self-start flex items-center gap-2.5">
        <div className="flex items-center gap-0.5 shrink-0 app-no-drag">
          <button
            onClick={() => void prevSong()}
            title="上一首"
            className="text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] am-press cursor-pointer p-1.5 rounded-md"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            onClick={togglePlay}
            disabled={!currentSong || isLoadingUrl}
            title={isPlaying ? '暂停' : '播放'}
            className="w-7 h-7 rounded-full hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-35 text-[var(--am-text-primary)] flex items-center justify-center am-press cursor-pointer"
          >
            {isLoadingUrl ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-[18px] h-[18px] fill-current" />
            ) : (
              <Play className="w-[18px] h-[18px] fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={() => void nextSong()}
            title="下一首"
            className="text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] am-press cursor-pointer p-1.5 rounded-md"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>
        </div>

        <div className="flex items-center shrink-0 app-no-drag">
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            aria-label="音量"
            title={activeHifi?.bitPerfect ? '音量 100% · 调低即退出直通' : `音量 ${Math.round(volume * 100)}%`}
            onChange={(e) => setVolume(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, var(--am-text-muted) ${volume * 100}%, var(--am-slider-track) ${volume * 100}%)`,
            }}
            className="am-volume-slider cursor-pointer"
          />
        </div>

        <div ref={qualityRef} className="relative shrink-0 app-no-drag">
          <button
            aria-expanded={showQualityMenu}
            onClick={() => setShowQualityMenu((v) => !v)}
            title={
              [audioMetaLine, activeHifi?.decodeLabel].filter(Boolean).join(' · ') || '切换音质'
            }
            className="h-7 px-2.5 rounded-md text-[11px] font-medium border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)] am-press cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <span className="max-w-20 truncate">{currentQualityLabel}</span>
            {currentSong && kbpsText && (
              <span className="am-quality-bitrate text-[10px] text-[var(--am-text-muted)] tabular-nums">
                {kbpsText}
              </span>
            )}
            {fxBadge && (
              <span className="px-1 rounded text-[9px] font-bold bg-[rgba(var(--am-accent-rgb),0.18)] text-[var(--am-accent)]">
                {fxBadge}
              </span>
            )}
          </button>

          {qualityMenu.rendered && (
            <div
              className={`${
                qualityMenu.closing ? 'am-popover-exit' : 'am-popover-enter'
              } am-quality-menu origin-top-left absolute left-0 top-9 w-64 overflow-y-auto rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] py-1.5 z-50`}
            >
              <div className="px-3 pt-1 pb-1.5 border-b border-[var(--am-border-subtle)] mb-1">
                <div className="text-[10.5px] font-medium text-[var(--am-text-muted)] mb-1.5 flex items-center justify-between">
                  <span>音效</span>
                  {inRoom && <span className="text-[9.5px] text-[var(--am-text-faint)]">一起听中</span>}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {AUDIO_FX_OPTIONS.map((opt) => {
                    const active = fxMode === opt.id
                    const compact = opt.id === 'slowed_reverb' ? 'Slowed' : opt.id === 'nightcore' ? 'NC' : '原声'
                    const blocked = inRoom && opt.id !== 'off'
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={blocked ? '一起听中暂不可用' : opt.label}
                        onClick={() => {
                          if (!setFxMode(opt.id)) {
                            showToastMessage('一起听中暂不可用')
                            return
                          }
                          showToastMessage(`已切换音效：${opt.label}`)
                        }}
                        className={`h-6 rounded-md text-[10.5px] font-medium border cursor-pointer transition ${
                          active
                            ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                            : blocked
                              ? 'bg-[var(--am-bg-surface)] text-[var(--am-text-faint)] border-[var(--am-border-subtle)] opacity-55'
                              : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)]'
                        }`}
                      >
                        {compact}
                      </button>
                    )
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !reverbEnabled
                    setReverbEnabled(next)
                    showToastMessage(next ? '已开启混响' : '已关闭混响')
                  }}
                  className={`mt-1.5 w-full h-6 px-2 rounded-md text-[10.5px] font-medium border cursor-pointer transition flex items-center justify-center ${
                    reverbEnabled
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-[rgba(var(--am-accent-rgb),0.35)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)]'
                  }`}
                >
                  混响 Reverb
                </button>
              </div>
              <div className="px-3 py-1 text-[11px] font-medium text-[var(--am-text-muted)]">
                {isLocal ? '本地音频信息' : '音频质量'}
              </div>
              {currentSong && audioMetaLine && (
                <div className="mx-2 mb-1.5 px-2 py-1 rounded-md bg-[var(--am-bg-surface)] text-[10px] text-[var(--am-text-secondary)] tabular-nums">
                  {audioMetaLine}
                </div>
              )}
              {currentSong && '__TAURI_INTERNALS__' in window && (
                <button
                  type="button"
                  className="w-full cursor-pointer px-3 py-1.5 text-left text-xs text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]"
                  onClick={() => {
                    setShowQualityMenu(false)
                    const { audioUrl, actualLevel, audioInfo } = usePlayerStore.getState()
                    setSpectrogramTrack({
                      epoch: trackEpoch,
                      qualities: isLoadingUrl ? [] : availableQualities,
                      playback: audioUrl && actualLevel && audioInfo?.isPreview === false
                        ? { url: audioUrl, level: actualLevel }
                        : null,
                    })
                  }}
                >
                  查看声谱图
                </button>
              )}
              {activeHifi && (
                <div className="mx-2 mb-1.5 px-2.5 py-2 rounded-md bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1 text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--am-text-primary)]">
                      {activeHifi.mode}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {activeHifi.decodeTag && (
                        <span
                          className={`px-1.5 py-[1px] rounded-full border text-[9px] font-semibold ${
                            activeHifi.decodeMode === 'hardware'
                              ? 'border-[rgba(var(--am-accent-rgb),0.5)] bg-[rgba(var(--am-accent-rgb),0.1)] text-[var(--am-accent)]'
                              : 'border-[var(--am-border)] text-[var(--am-text-secondary)]'
                          }`}
                        >
                          {activeHifi.decodeTag}
                        </span>
                      )}
                      {activeHifi.bitPerfect && (
                        <span className="px-1.5 py-[1px] rounded-full border border-[rgba(var(--am-accent-rgb),0.45)] text-[9px] font-semibold text-[var(--am-accent)]">
                          Bit-Perfect
                        </span>
                      )}
                    </div>
                  </div>
                  {activeHifi.decoderName && (
                    <div className="text-[var(--am-text-muted)] truncate" title={activeHifi.decodeLabel}>
                      解码：{activeHifi.decodeLabel}
                    </div>
                  )}
                  {activeHifi.deviceName && (
                    <div className="text-[var(--am-text-muted)] truncate" title={activeHifi.deviceName}>
                      {activeHifi.deviceName}
                    </div>
                  )}
                  <div className="text-[var(--am-text-secondary)] tabular-nums">
                    {activeHifi.source && `${activeHifi.source} → `}{activeHifi.output}
                  </div>
                  {activeHifi.warning && (
                    <div className="text-amber-300/95 leading-snug">{activeHifi.warning}</div>
                  )}
                </div>
              )}
              {!isLocal && QUALITY_OPTIONS.map((opt) => {
                const supported = !currentSong || availableQualities.includes(opt.value)
                const isSelected = quality === opt.value
                const isActual = Boolean(
                  currentSong && actualLevel === opt.value && actualLevel !== quality,
                )
                return (
                  <button
                    key={opt.value}
                    disabled={!supported}
                    onClick={() => {
                      if (!supported) return
                      setShowQualityMenu(false)
                      void setQuality(opt.value)
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition ${
                      supported
                        ? 'hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)] am-press cursor-pointer'
                        : 'text-[var(--am-text-faint)] opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span>{opt.label}</span>
                      {opt.badge && (
                        <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-[rgba(var(--am-accent-rgb),0.2)] text-[var(--am-accent)]">
                          {opt.badge}
                        </span>
                      )}
                    </span>
                    {!supported ? (
                      <span className="text-[10px] text-[var(--am-text-faint)]">无音源</span>
                    ) : isSelected ? (
                      <Check className="w-3.5 h-3.5 text-[var(--am-accent)]" />
                    ) : isActual ? (
                      <span className="text-[10px] text-[var(--am-text-muted)]">当前</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {currentSong && spectrogramTrack?.epoch === trackEpoch && (
        <TrackSpectrogram
          epoch={trackEpoch}
          songId={currentSong.id}
          songName={formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)}
          localUrl={localAudioUrl}
          qualities={spectrogramTrack.qualities}
          playback={spectrogramTrack.playback}
          onClose={() => setSpectrogramTrack(null)}
        />
      )}

      <div
        onClick={() => {
          if (currentSong) onToggleLyrics()
        }}
        title={currentSong ? '点击展开/收起歌词' : undefined}
        className={`am-now-playing relative z-10 min-w-0 w-full h-9 bg-[var(--am-bg-lcd)] rounded-lg border border-[var(--am-border)] flex items-center overflow-hidden app-no-drag transition ${
          currentSong ? 'cursor-pointer hover:bg-[var(--am-bg-lcd-hover)]' : ''
        }`}
      >
        {cover ? (
          <SmoothImage
            src={cover}
            alt={currentSong?.name}
            priority="high"
            thumbSize={120}
            wrapperClassName="w-9 h-9 shrink-0"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-9 h-9 bg-[var(--am-bg-surface)] flex items-center justify-center text-[var(--am-text-muted)] shrink-0">
            <Disc3 className="w-4 h-4" />
          </div>
        )}

        <div className="min-w-10 shrink-0 h-full pb-[2px] flex flex-col items-center justify-center gap-0.5 pl-1">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setPlayMode(playMode === 'shuffle' ? 'sequence' : 'shuffle')
            }}
            title={playMode === 'shuffle' ? '随机播放：已开启' : '随机播放：已关闭'}
            className={`p-0.5 rounded transition cursor-pointer ${
              playMode === 'shuffle'
                ? 'text-[var(--am-accent)]'
                : 'text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)]'
            }`}
          >
            <Shuffle className="w-2.5 h-2.5" />
          </button>
          <span className="text-[9.5px] leading-none text-[var(--am-text-muted)] tabular-nums">
            {currentSong ? <PlaybackTime /> : '0:00'}
          </span>
        </div>

        <div className="flex-1 min-w-0 h-full pb-[3px] px-2 flex flex-col items-center justify-center text-center overflow-hidden">
          <div
            onContextMenu={(e) => {
              if (!currentSong) return
              const entries: ContextMenuEntry[] = [
                ...(songChorus && songChorus.songId === currentSong.id
                  ? [
                      {
                        label: `空降副歌（${formatTime(songChorus.startSec)}）`,
                        icon: 'play' as const,
                        onSelect: () => jumpToChorus(songChorus.startSec),
                      },
                    ]
                  : []),
                ...(onOpenMemory && currentSong.id > 0
                  ? [
                      {
                        label: '回忆坐标（初听时间）',
                        icon: 'history' as const,
                        onSelect: onOpenMemory,
                      },
                    ]
                  : []),
              ]
              if (entries.length > 0) openActionMenu(e, entries)
            }}
            className="text-[12px] leading-tight font-medium text-[var(--am-text-primary)] truncate max-w-full"
          >
            {displaySongName}
          </div>
          {currentSong && (
            <div className="w-full min-w-0 overflow-hidden text-[10px] leading-tight text-[var(--am-text-muted)] text-center">
              <MarqueeText
                watchKey={`${currentSong.id}-${getSongArtistList(currentSong)
                  .map((a) => a.name)
                  .join('/')}`}
                fadePx={10}
                speed={22}
                align="center"
                bleedLeft={false}
                className="w-full min-w-0"
              >
                {getSongArtistList(currentSong).map((ar, i, arr) => (
                  <span key={`${ar.id}-${i}`} className="inline-flex items-center">
                    <button
                      disabled={!ar.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenArtist(ar.id)
                      }}
                      className="enabled:hover:text-[var(--am-text-primary)] enabled:cursor-pointer transition"
                    >
                      {ar.name}
                    </button>
                    {i < arr.length - 1 && (
                      <span className="mx-1 text-[var(--am-text-faint)]">/</span>
                    )}
                  </span>
                ))}
                {(currentSong.al?.name ?? currentSong.album?.name) && (
                  <span className="text-[var(--am-text-faint)]">
                    {' — '}
                    {currentSong.al?.name ?? currentSong.album?.name}
                  </span>
                )}
              </MarqueeText>
            </div>
          )}
        </div>

        <div className="min-w-10 shrink-0 h-full pb-[2px] flex flex-col items-center justify-center gap-0.5">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setPlayMode(playMode === 'loop' ? 'sequence' : 'loop')
            }}
            title={playMode === 'loop' ? '单曲循环：已开启' : '单曲循环：已关闭'}
            className={`p-0.5 rounded transition cursor-pointer ${
              playMode === 'loop'
                ? 'text-[var(--am-accent)]'
                : 'text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)]'
            }`}
          >
            {playMode === 'loop' ? (
              <Repeat1 className="w-2.5 h-2.5" />
            ) : (
              <Repeat className="w-2.5 h-2.5" />
            )}
          </button>
          <span className="text-[9.5px] leading-none text-[var(--am-text-muted)] tabular-nums">
            {currentSong ? <PlaybackTime remaining /> : '0:00'}
          </span>
        </div>

        <div className="w-9 shrink-0 h-full flex items-center justify-center">
          {currentSong && onToggleLike && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                onToggleLike()
              }}
              title={isLiked ? '取消喜欢' : '喜欢'}
              className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition am-press cursor-pointer ${
                isLiked
                  ? 'text-[var(--am-accent)]'
                  : 'text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        <PlaybackProgress handleSeek={handleSeek} onJumpChorus={jumpToChorus} />
      </div>

      <div className="am-player-actions z-20 justify-self-end flex items-center gap-2 relative">
        <div className="am-player-tools flex items-center gap-1.5 app-no-drag">
          <button
            type="button"
            onClick={onToggleTuning}
            title="高级调音台"
            aria-label="高级调音台"
            aria-pressed={showTuning}
            className={`w-7 h-7 rounded-md border inline-flex items-center justify-center am-press cursor-pointer focus:outline-none shrink-0 transition ${
              showTuning
                ? 'border-transparent text-[var(--am-accent-fg)] bg-[var(--am-accent)]'
                : 'border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleQueue}
            title="当前播放列表"
            className={`w-7 h-7 rounded-md border inline-flex items-center justify-center am-press cursor-pointer focus:outline-none shrink-0 transition ${
              showQueue
                ? 'border-transparent text-[var(--am-accent-fg)] bg-[var(--am-accent)]'
                : 'border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
          </button>

          {onToggleListenTogether && (
            <button
              onClick={onToggleListenTogether}
              title={inListenTogetherRoom ? '一起听（房间中）' : '一起听'}
              className={`w-7 h-7 rounded-md border inline-flex items-center justify-center am-press cursor-pointer focus:outline-none shrink-0 transition ${
                inListenTogetherRoom || showListenTogether
                  ? 'border-transparent text-[var(--am-accent-fg)] bg-[var(--am-accent)]'
                  : 'border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
            </button>
          )}

          {window.electronAPI?.toggleDesktopLyric && onToggleDesktopLyric && (
            <button
              onClick={onToggleDesktopLyric}
              title={desktopLyricOpen ? '关闭桌面歌词' : '开启桌面歌词'}
              className={`w-7 h-7 rounded-md border inline-flex items-center justify-center text-[11px] font-semibold am-press cursor-pointer focus:outline-none shrink-0 transition ${
                desktopLyricOpen
                  ? 'border-transparent text-[var(--am-accent-fg)] bg-[var(--am-accent)]'
                  : 'border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]'
              }`}
            >
              词
            </button>
          )}

          <SearchBox
            value={searchInput}
            onChange={onSearchInputChange}
            onSubmitKeyword={onSearchKeyword}
            onPlaySong={onPlaySong}
            onOpenArtist={onOpenArtist}
            onOpenAlbum={onOpenAlbum}
            onOpenPlaylist={onOpenPlaylist}
            onOpenRecognize={onOpenRecognize}
          />
        </div>

        {window.electronAPI && (
          <div className="am-window-controls flex items-center gap-0.5 pl-1.5 border-l border-[var(--am-border)] shrink-0 app-no-drag">
            {onToggleMiniMode && window.electronAPI.setMiniMode && (
              <button
                onClick={onToggleMiniMode}
                title="迷你播放器"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => void window.electronAPI?.windowMinimize()}
              title="最小化"
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void window.electronAPI?.windowToggleMaximize()}
              title={isMaximized ? '还原' : '最大化'}
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
            >
              {isMaximized ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              onClick={() => void window.electronAPI?.windowClose()}
              title="关闭"
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-white hover:bg-[var(--am-accent)] am-press cursor-pointer transition focus:outline-none"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
      )}
    </>
  )
}
