import { create } from 'zustand'
import {
  getLyric,
  getSongArtists,
  getSongAvailableQualities,
  getSongCover,
  getSongUrl,
  QUALITY_OPTIONS,
  type AudioQualityLevel,
  type AudioStreamInfo,
  type RecentPlayItem,
  type Song,
} from '../api/netease'
import {
  applyAdaptiveTheme,
  DEFAULT_THEME,
  extractThemeFromCover,
  type AdaptiveTheme,
} from '../core/colorExtractor'
import { parseLrcWithTranslation, type LyricLine } from '../core/lyricParser'
import {
  hasScrapableSources,
  loadAutoScrapeLyricEnabled,
  loadLyricScrapeNotifyEnabled,
  loadLyricScrapeNotifyMode,
  loadLyricScrapeSources,
  saveAutoScrapeLyricEnabled,
  saveLyricScrapeNotifyEnabled,
  saveLyricScrapeNotifyMode,
  saveLyricScrapeSources,
  scrapeLyricsForSong,
  type LyricScrapeNotifyMode,
  type LyricScrapeResult,
  type LyricScrapeSources,
} from '../core/lyricScraper'
import {
  loadAutoTranslateLyricEnabled,
  needsLyricTranslation,
  saveAutoTranslateLyricEnabled,
  translateLyricsWithBing,
} from '../core/lyricTranslator'
import { showToastMessage } from './toastStore'

export type PlayMode = 'sequence' | 'loop' | 'shuffle'
export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'
export type SleepTimerMode = 'off' | 'afterTrack' | 'countdown'

export interface PlayOptions {
  heartbeat?: boolean
  autoAdvance?: boolean
  consecutiveErrors?: number
  initialTime?: number
  autoPlay?: boolean
}

export interface PreparedSongPayload {
  song: Song
  url: string
  level: string
  br: number
  type: string
  size: number
  sr: number
  lyrics: LyricLine[]
  pureMusic?: boolean
  availableQualities: AudioQualityLevel[]
}

const QUALITY_STORAGE_KEY = 'netease_player_quality_level'
const DOWNLOAD_QUALITY_STORAGE_KEY = 'netease_player_download_quality_level'
const ADAPTIVE_THEME_STORAGE_KEY = 'netease_player_adaptive_theme'
const THEME_MODE_STORAGE_KEY = 'netease_player_theme_mode'
const AUTO_PLAY_LAST_STORAGE_KEY = 'netease_player_auto_play_last'
const LAST_SESSION_STORAGE_KEY = 'netease_player_last_session'
const VOLUME_STORAGE_KEY = 'netease_player_volume'
const SHOW_TRANSLATION_STORAGE_KEY = 'netease_player_show_translation'
const SHOW_ROMAJI_STORAGE_KEY = 'netease_player_show_romaji'
const SHOW_SPECTRUM_STORAGE_KEY = 'netease_player_show_spectrum'

function loadShowRomaji(): boolean {
  try {
    return localStorage.getItem(SHOW_ROMAJI_STORAGE_KEY) === 'true'
  } catch {
  }
  return false
}
const AUTO_MIX_STORAGE_KEY = 'netease_player_automix'
const MV_MINI_WINDOW_STORAGE_KEY = 'netease_player_mv_mini_window'
const RECENT_HISTORY_STORAGE_KEY = 'netease_player_recent_history'
const PLAYBACK_RATE_STORAGE_KEY = 'netease_player_playback_rate'

function loadSavedPlaybackRate(): number {
  try {
    const raw = Number(localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY))
    if (Number.isFinite(raw) && raw >= 0.5 && raw <= 2) return raw
  } catch {
  }
  return 1
}

function loadThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_MODE_STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
  }
  return 'system'
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light'
  }
  return 'dark'
}

function applyResolvedTheme(resolved: ResolvedTheme, adaptiveTheme?: AdaptiveTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
  if (adaptiveTheme) {
    applyAdaptiveTheme(adaptiveTheme, resolved)
  }
}

function loadSavedQuality(key = QUALITY_STORAGE_KEY, fallback: AudioQualityLevel = 'exhigh'): AudioQualityLevel {
  try {
    const raw = localStorage.getItem(key)
    if (QUALITY_OPTIONS.some((q) => q.value === raw)) {
      return raw as AudioQualityLevel
    }
  } catch {
  }
  return fallback
}

function loadAdaptiveThemeEnabled(): boolean {
  try {
    const raw = localStorage.getItem(ADAPTIVE_THEME_STORAGE_KEY)
    if (raw === 'false') return false
  } catch {
  }
  return true
}

function loadSavedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY)
    if (raw !== null) {
      const val = Number(raw)
      if (Number.isFinite(val)) return Math.max(0, Math.min(1, val))
    }
  } catch {
  }
  return 0.8
}

function loadShowTranslation(): boolean {
  try {
    return localStorage.getItem(SHOW_TRANSLATION_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

function loadShowSpectrum(): boolean {
  try {
    return localStorage.getItem(SHOW_SPECTRUM_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

function loadAutomixEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_MIX_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

function loadMvMiniWindowEnabled(): boolean {
  try {
    return localStorage.getItem(MV_MINI_WINDOW_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

function loadRecentHistory(): RecentPlayItem[] {
  try {
    const raw = localStorage.getItem(RECENT_HISTORY_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const items: RecentPlayItem[] = []
    for (const item of parsed) {
      if (item?.song?.id && item.song.id > 0) {
        items.push({
          song: item.song as Song,
          playTime: typeof item.playTime === 'number' ? item.playTime : 0,
        })
      } else if (item?.id && typeof item.id === 'number' && item.id > 0) {
        items.push({ song: item as Song, playTime: 0 })
      }
    }
    return items
  } catch {
  }
  return []
}

function saveRecentHistory(list: RecentPlayItem[]): void {
  try {
    localStorage.setItem(RECENT_HISTORY_STORAGE_KEY, JSON.stringify(list.slice(0, 150)))
  } catch {
  }
}

function prependRecentSong(list: RecentPlayItem[], song: Song): RecentPlayItem[] {
  if (!song.id || song.id < 0) return list
  const entry: RecentPlayItem = { song, playTime: Date.now() }
  const next = [entry, ...list.filter((item) => item.song.id !== song.id)].slice(0, 150)
  saveRecentHistory(next)
  return next
}

let lyricSessionSeq = 0
let activeLocalFilePath: string | null = null
let activePureMusicFlag = false

function dispatchLyricFoundNotification(
  song: Song,
  result: LyricScrapeResult,
  mode: LyricScrapeNotifyMode,
): void {
  const detail = result.hasTranslation ? `${result.sourceLabel} · 含翻译` : result.sourceLabel
  showToastMessage(`已为《${song.name}》找到歌词（${detail}）`)

  if ((mode === 'smart' || mode === 'system') && window.electronAPI?.showNotification) {
    const artist = getSongArtists(song)
    const body = `${song.name}${artist && artist !== '未知歌手' ? ` — ${artist}` : ''}\n来源：${detail}`
    void window.electronAPI.showNotification({
      title: 'cTunes · 已找到歌词',
      body,
      onlyWhenUnfocused: mode === 'smart',
    })
  }
}

async function resolveSongPayload(
  songId: number,
  quality: AudioQualityLevel,
): Promise<{
  url: string | null
  level: string
  br: number
  type: string
  size: number
  sr: number
  lyrics: LyricLine[]
  pureMusic: boolean
  availableQualities: AudioQualityLevel[]
}> {
  const [{ url, level, br, type, size, sr }, lyricData, available] = await Promise.all([
    getSongUrl(songId, quality),
    getLyric(songId).catch(() => ({
      lrc: '',
      tlyric: '',
      romalrc: '',
      yrc: '',
      pureMusic: false,
    })),
    getSongAvailableQualities(songId).catch(() => [] as AudioQualityLevel[]),
  ])
  const lyrics = parseLrcWithTranslation(
    lyricData.lrc,
    lyricData.tlyric,
    lyricData.romalrc,
    lyricData.yrc,
  )
  const mergedAvailable =
    QUALITY_OPTIONS.some((q) => q.value === level) &&
    !available.includes(level as AudioQualityLevel)
      ? [...available, level as AudioQualityLevel]
      : available
  return {
    url,
    level,
    br,
    type,
    size,
    sr,
    lyrics,
    pureMusic: Boolean(lyricData.pureMusic),
    availableQualities: mergedAvailable,
  }
}

function loadAutoPlayLast(): boolean {
  try {
    return (
      localStorage.getItem(AUTO_PLAY_LAST_STORAGE_KEY) === 'true' ||
      localStorage.getItem('netease_player_auto_play_liked') === 'true'
    )
  } catch {
    return false
  }
}

function saveLastSession(song: Song, queue: Song[]): void {
  try {
    localStorage.setItem(
      LAST_SESSION_STORAGE_KEY,
      JSON.stringify({
        song,
        queue: queue.slice(0, 100),
      }),
    )
  } catch {
  }
}

function loadLastSession(): { song: Song; queue: Song[] } | null {
  try {
    const raw = localStorage.getItem(LAST_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { song?: Song; queue?: Song[] }
    if (parsed?.song?.id && parsed.song.id > 0) {
      return { song: parsed.song, queue: Array.isArray(parsed.queue) ? parsed.queue : [parsed.song] }
    }
  } catch {
  }
  return null
}

interface PlayerState {
  queue: Song[]
  currentIndex: number
  currentSong: Song | null
  audioUrl: string | null
  isPlaying: boolean
  isLoadingUrl: boolean
  currentTime: number
  duration: number
  volume: number
  playMode: PlayMode
  isHeartbeatMode: boolean
  recentHistory: RecentPlayItem[]
  quality: AudioQualityLevel
  downloadQuality: AudioQualityLevel
  adaptiveThemeEnabled: boolean
  themeMode: ThemeMode
  resolvedTheme: ResolvedTheme
  autoPlayLast: boolean
  showTranslation: boolean
  showRomaji: boolean
  lyricOffsetSec: number
  showSpectrum: boolean
  automixEnabled: boolean
  mvMiniWindowEnabled: boolean
  autoScrapeLyricEnabled: boolean
  lyricScrapeNotifyEnabled: boolean
  lyricScrapeNotifyMode: LyricScrapeNotifyMode
  lyricScrapeSources: LyricScrapeSources
  autoTranslateLyricEnabled: boolean
  isScrapingLyric: boolean
  isTranslatingLyric: boolean
  scrapedLyricSource: string | null
  isAutomixing: boolean
  playbackRate: number
  sleepTimerMode: SleepTimerMode
  sleepTimerEndAt: number | null
  trackEpoch: number
  actualLevel: string | null
  audioInfo: AudioStreamInfo | null
  availableQualities: AudioQualityLevel[]
  pendingSeekTime: number | null
  seekTarget: { time: number; nonce: number } | null
  manualSeekEvent: { time: number; nonce: number } | null
  theme: AdaptiveTheme
  lyrics: LyricLine[]
  errorMsg: string | null

  playSong: (song: Song, queue?: Song[], options?: PlayOptions) => Promise<void>
  playNext: (song: Song) => 'played' | 'added' | 'alreadyCurrent'
  reorderQueue: (fromIndex: number, toIndex: number) => void
  syncQueueOnly: (queue: Song[]) => void
  playLocalFile: (
    filePath: string,
    title: string,
    artist: string,
    ext: string,
    size: number,
    album?: string,
  ) => void
  removeFromQueue: (index: number) => void
  clearQueue: () => void
  setPlaybackRate: (rate: number) => void
  setSleepTimerMinutes: (minutes: number) => void
  setSleepTimerAfterTrack: () => void
  clearSleepTimer: () => void
  setHeartbeatMode: (enabled: boolean) => void
  togglePlay: () => void
  setIsPlaying: (playing: boolean) => void
  nextSong: (autoAdvance?: boolean, consecutiveErrors?: number) => Promise<void>
  prevSong: () => Promise<void>
  recoverCurrentTrackUrl: (resumeSec: number) => Promise<boolean>
  setCurrentTime: (time: number) => void
  setDuration: (duration: number) => void
  setVolume: (volume: number) => void
  setPlayMode: (mode: PlayMode) => void
  cyclePlayMode: () => void
  setQuality: (quality: AudioQualityLevel) => Promise<void>
  setDownloadQuality: (quality: AudioQualityLevel) => void
  setAdaptiveThemeEnabled: (enabled: boolean) => void
  setThemeMode: (mode: ThemeMode) => void
  setAutoPlayLast: (enabled: boolean) => void
  setShowTranslation: (enabled: boolean) => void
  setShowRomaji: (enabled: boolean) => void
  adjustLyricOffset: (deltaSec: number) => void
  resetLyricOffset: () => void
  setShowSpectrum: (enabled: boolean) => void
  setAutomixEnabled: (enabled: boolean) => void
  setMvMiniWindowEnabled: (enabled: boolean) => void
  setAutoScrapeLyricEnabled: (enabled: boolean) => void
  setLyricScrapeNotifyEnabled: (enabled: boolean) => void
  setLyricScrapeNotifyMode: (mode: LyricScrapeNotifyMode) => void
  setLyricScrapeSources: (sources: LyricScrapeSources) => void
  setAutoTranslateLyricEnabled: (enabled: boolean) => void
  scrapeCurrentSongLyrics: (options?: { force?: boolean; notify?: boolean }) => Promise<boolean>
  translateCurrentSongLyrics: (options?: { manual?: boolean }) => Promise<boolean>
  setIsAutomixing: (mixing: boolean) => void
  pickNextQueueSong: () => Song | null
  prepareSongPayload: (song: Song) => Promise<PreparedSongPayload | null>
  commitAutoMixTrack: (prepared: PreparedSongPayload, currentTime: number) => void
  seekTo: (time: number) => void
  notifyManualSeek: (time: number) => void
  clearSeekTarget: () => void
  restoreLastSession: () => void
  clearPendingSeek: () => void
  clearError: () => void
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  queue: [],
  currentIndex: -1,
  currentSong: null,
  audioUrl: null,
  isPlaying: false,
  isLoadingUrl: false,
  currentTime: 0,
  duration: 0,
  volume: loadSavedVolume(),
  playMode: 'sequence',
  isHeartbeatMode: false,
  recentHistory: loadRecentHistory(),
  quality: loadSavedQuality(QUALITY_STORAGE_KEY, 'exhigh'),
  downloadQuality: loadSavedQuality(DOWNLOAD_QUALITY_STORAGE_KEY, 'lossless'),
  adaptiveThemeEnabled: loadAdaptiveThemeEnabled(),
  themeMode: loadThemeMode(),
  resolvedTheme: resolveTheme(loadThemeMode()),
  autoPlayLast: loadAutoPlayLast(),
  showTranslation: loadShowTranslation(),
  showRomaji: loadShowRomaji(),
  lyricOffsetSec: 0,
  showSpectrum: loadShowSpectrum(),
  automixEnabled: loadAutomixEnabled(),
  mvMiniWindowEnabled: loadMvMiniWindowEnabled(),
  autoScrapeLyricEnabled: loadAutoScrapeLyricEnabled(),
  lyricScrapeNotifyEnabled: loadLyricScrapeNotifyEnabled(),
  lyricScrapeNotifyMode: loadLyricScrapeNotifyMode(),
  lyricScrapeSources: loadLyricScrapeSources(),
  autoTranslateLyricEnabled: loadAutoTranslateLyricEnabled(),
  isScrapingLyric: false,
  isTranslatingLyric: false,
  scrapedLyricSource: null,
  isAutomixing: false,
  playbackRate: loadSavedPlaybackRate(),
  sleepTimerMode: 'off',
  sleepTimerEndAt: null,
  trackEpoch: 0,
  actualLevel: null,
  audioInfo: null,
  availableQualities: QUALITY_OPTIONS.map((q) => q.value),
  pendingSeekTime: null,
  seekTarget: null,
  manualSeekEvent: null,
  theme: DEFAULT_THEME,
  lyrics: [],
  errorMsg: null,

  playSong: async (song, newQueue, options) => {
    const state = get()
    const queue =
      newQueue ??
      (state.queue.some((s) => s.id === song.id) ? state.queue : [song, ...state.queue])
    const index = queue.findIndex((s) => s.id === song.id)
    const isHeartbeatMode =
      options?.heartbeat !== undefined
        ? options.heartbeat
        : newQueue && newQueue !== state.queue
          ? false
          : !newQueue && !state.queue.some((s) => s.id === song.id)
            ? false
            : state.isHeartbeatMode
    const autoAdvance = Boolean(options?.autoAdvance)
    const autoPlay = options?.autoPlay !== false
    const consecutiveErrors = options?.consecutiveErrors ?? 0
    const initialTime =
      options?.initialTime !== undefined && Number.isFinite(options.initialTime) && options.initialTime > 0
        ? options.initialTime
        : null
    saveLastSession(song, queue)
    lyricSessionSeq += 1
    activeLocalFilePath = null
    activePureMusicFlag = false

    set({
      queue,
      currentIndex: index,
      currentSong: song,
      isHeartbeatMode,
      isAutomixing: false,
      trackEpoch: state.trackEpoch + 1,
      isLoadingUrl: true,
      isPlaying: false,
      currentTime: initialTime ?? 0,
      pendingSeekTime: initialTime,
      errorMsg: null,
      lyrics: [],
      isScrapingLyric: false,
      isTranslatingLyric: false,
      scrapedLyricSource: null,
    })

    const coverUrl = getSongCover(song)
    if (state.adaptiveThemeEnabled) {
      void extractThemeFromCover(coverUrl).then((theme) => {
        if (get().currentSong?.id !== song.id || !get().adaptiveThemeEnabled) return
        applyAdaptiveTheme(theme, get().resolvedTheme)
        set({ theme })
      })
    }

    const maxSkips = Math.min(queue.length, 8)
    const canAutoSkip = autoAdvance && queue.length > 1 && consecutiveErrors + 1 < maxSkips

    try {
      const resolved = await resolveSongPayload(song.id, state.quality)
      if (get().currentSong?.id !== song.id) return

      if (!resolved.url) {
        if (canAutoSkip) {
          await get().nextSong(true, consecutiveErrors + 1)
          return
        }
        set({
          audioUrl: null,
          actualLevel: null,
          audioInfo: null,
          availableQualities: resolved.availableQualities,
          isLoadingUrl: false,
          isPlaying: false,
          lyrics: resolved.lyrics,
          errorMsg: `《${song.name}》暂无可用播放地址（可能需要登录或 VIP 权限）`,
        })
        return
      }

      activePureMusicFlag = resolved.pureMusic
      set({
        audioUrl: resolved.url,
        actualLevel: resolved.level,
        audioInfo: { br: resolved.br, type: resolved.type, size: resolved.size, sr: resolved.sr },
        availableQualities: resolved.availableQualities,
        recentHistory: prependRecentSong(get().recentHistory, song),
        trackEpoch: get().trackEpoch + 1,
        isLoadingUrl: false,
        isPlaying: autoPlay,
        lyrics: resolved.lyrics,
        isTranslatingLyric: false,
        scrapedLyricSource: null,
      })

      if (resolved.lyrics.length === 0 && !resolved.pureMusic && get().autoScrapeLyricEnabled) {
        void get().scrapeCurrentSongLyrics({ force: false, notify: true })
      } else if (
        resolved.lyrics.length > 0 &&
        get().autoTranslateLyricEnabled &&
        get().showTranslation
      ) {
        void get().translateCurrentSongLyrics()
      }
    } catch (err) {
      if (get().currentSong?.id !== song.id) return
      if (canAutoSkip) {
        await get().nextSong(true, consecutiveErrors + 1)
        return
      }
      set({
        isLoadingUrl: false,
        isPlaying: false,
        errorMsg: err instanceof Error ? err.message : '获取播放地址失败',
      })
    }
  },

  playLocalFile: (filePath, title, artist, ext, size, album) => {
    const fileUrl = `file:///${filePath.replace(/\\/g, '/')}`
    lyricSessionSeq += 1
    activeLocalFilePath = filePath
    activePureMusicFlag = false
    applyAdaptiveTheme(DEFAULT_THEME)
    set({
      currentSong: {
        id: -Date.now(),
        name: title,
        artists: [{ id: 0, name: artist || '本地文件' }],
        ...(album ? { al: { id: 0, name: album } } : {}),
      },
      isHeartbeatMode: false,
      isAutomixing: false,
      trackEpoch: get().trackEpoch + 1,
      audioUrl: fileUrl,
      actualLevel: null,
      audioInfo: { br: 0, type: ext, size, sr: 0 },
      isLoadingUrl: false,
      isPlaying: true,
      currentTime: 0,
      pendingSeekTime: null,
      lyrics: [],
      isScrapingLyric: false,
      isTranslatingLyric: false,
      scrapedLyricSource: null,
      errorMsg: null,
      theme: DEFAULT_THEME,
    })

    if (get().autoScrapeLyricEnabled) {
      void get().scrapeCurrentSongLyrics({ force: false, notify: true })
    }
  },

  syncQueueOnly: (nextQueue) => {
    if (nextQueue.length === 0) return
    const { currentSong } = get()
    const nextIndex = currentSong ? nextQueue.findIndex((s) => s.id === currentSong.id) : -1
    const sessionSong = currentSong ?? nextQueue[0]
    if (sessionSong) {
      saveLastSession(sessionSong, nextQueue)
    }
    set({
      queue: nextQueue,
      currentIndex: nextIndex,
    })
  },

  removeFromQueue: (index) => {
    const { queue, currentIndex, isHeartbeatMode, playSong, clearQueue } = get()
    if (index < 0 || index >= queue.length) return
    const nextQueue = queue.filter((_, i) => i !== index)
    if (nextQueue.length === 0) {
      clearQueue()
      return
    }
    if (index === currentIndex) {
      const nextIdx = Math.min(index, nextQueue.length - 1)
      void playSong(nextQueue[nextIdx], nextQueue, { heartbeat: isHeartbeatMode })
      return
    }
    const nextCurrentIndex = index < currentIndex ? currentIndex - 1 : currentIndex
    const currentSong = nextQueue[nextCurrentIndex] ?? null
    if (currentSong) saveLastSession(currentSong, nextQueue)
    set({
      queue: nextQueue,
      currentIndex: nextCurrentIndex,
      currentSong,
    })
  },

  clearQueue: () => {
    lyricSessionSeq += 1
    activeLocalFilePath = null
    activePureMusicFlag = false
    set({
      queue: [],
      currentIndex: -1,
      currentSong: null,
      audioUrl: null,
      isPlaying: false,
      isLoadingUrl: false,
      isHeartbeatMode: false,
      isAutomixing: false,
      trackEpoch: get().trackEpoch + 1,
      currentTime: 0,
      duration: 0,
      actualLevel: null,
      audioInfo: null,
      lyrics: [],
      isScrapingLyric: false,
      isTranslatingLyric: false,
      scrapedLyricSource: null,
      errorMsg: null,
    })
  },

  setHeartbeatMode: (enabled) => set({ isHeartbeatMode: enabled }),

  togglePlay: () => {
    const { audioUrl, isPlaying } = get()
    if (!audioUrl) return
    set({ isPlaying: !isPlaying })
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  nextSong: async (autoAdvance = false, consecutiveErrors = 0) => {
    const { queue, currentIndex, playMode, playSong } = get()
    if (queue.length === 0) return

    let nextIdx = currentIndex
    if (playMode === 'shuffle' && queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queue.length)
      } while (nextIdx === currentIndex)
    } else {
      nextIdx = (currentIndex + 1) % queue.length
    }
    await playSong(queue[nextIdx], queue, { autoAdvance, consecutiveErrors })
  },

  prevSong: async () => {
    const { queue, currentIndex, playSong } = get()
    if (queue.length === 0) return
    const prevIdx = (currentIndex - 1 + queue.length) % queue.length
    await playSong(queue[prevIdx], queue)
  },

  recoverCurrentTrackUrl: async (resumeSec) => {
    const { currentSong, quality } = get()
    if (!currentSong || currentSong.id < 0) return false
    const targetSongId = currentSong.id
    const safeResume = Number.isFinite(resumeSec) && resumeSec > 0 ? resumeSec : 0
    try {
      const { url, level, br, type, size, sr } = await getSongUrl(targetSongId, quality)
      const latest = get()
      if (latest.currentSong?.id !== targetSongId) return false
      if (!url) return false
      set({
        audioUrl: url,
        actualLevel: level,
        audioInfo: { br, type, size, sr },
        isAutomixing: false,
        trackEpoch: latest.trackEpoch + 1,
        isLoadingUrl: false,
        pendingSeekTime: safeResume,
        isPlaying: latest.isPlaying,
        errorMsg: null,
      })
      return true
    } catch {
      return false
    }
  },

  setCurrentTime: (time) => set({ currentTime: time }),
  setDuration: (duration) => set({ duration }),
  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(1, volume))
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped))
    } catch {
    }
    set({ volume: clamped })
  },

  setPlayMode: (playMode) => set({ playMode }),

  cyclePlayMode: () => {
    const order: PlayMode[] = ['sequence', 'loop', 'shuffle']
    const next = order[(order.indexOf(get().playMode) + 1) % order.length]
    set({ playMode: next })
  },

  setQuality: async (quality) => {
    try {
      localStorage.setItem(QUALITY_STORAGE_KEY, quality)
    } catch {
    }
    const { currentSong, currentTime, isPlaying } = get()
    set({ quality, errorMsg: null })

    if (!currentSong) return

    set({ isLoadingUrl: true })
    try {
      const { url, level, br, type, size, sr } = await getSongUrl(currentSong.id, quality)
      if (get().currentSong?.id !== currentSong.id) return

      if (!url) {
        set({
          isLoadingUrl: false,
          errorMsg: '当前音质暂无可用资源，请尝试登录或切换其他音质',
        })
        return
      }

      const selectedLabel = QUALITY_OPTIONS.find((q) => q.value === quality)?.shortLabel ?? quality
      const actualLabel = QUALITY_OPTIONS.find((q) => q.value === level)?.shortLabel ?? level
      const downgradedMsg =
        level && level !== quality
          ? `已选择「${selectedLabel}」，当前账号或曲目权限实际返回「${actualLabel}」`
          : null

      set({
        audioUrl: url,
        actualLevel: level,
        audioInfo: { br, type, size, sr },
        isAutomixing: false,
        trackEpoch: get().trackEpoch + 1,
        isLoadingUrl: false,
        pendingSeekTime: currentTime,
        isPlaying,
        errorMsg: downgradedMsg,
      })
    } catch (err) {
      set({
        isLoadingUrl: false,
        errorMsg: err instanceof Error ? err.message : '切换音质失败',
      })
    }
  },

  setDownloadQuality: (downloadQuality) => {
    try {
      localStorage.setItem(DOWNLOAD_QUALITY_STORAGE_KEY, downloadQuality)
    } catch {
    }
    set({ downloadQuality })
  },

  setAdaptiveThemeEnabled: (enabled) => {
    try {
      localStorage.setItem(ADAPTIVE_THEME_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ adaptiveThemeEnabled: enabled })
    if (!enabled) {
      applyAdaptiveTheme(DEFAULT_THEME, get().resolvedTheme)
      set({ theme: DEFAULT_THEME })
    } else {
      const song = get().currentSong
      if (song) {
        void extractThemeFromCover(getSongCover(song)).then((theme) => {
          if (get().currentSong?.id !== song.id || !get().adaptiveThemeEnabled) return
          applyAdaptiveTheme(theme, get().resolvedTheme)
          set({ theme })
        })
      }
    }
  },

  setThemeMode: (mode) => {
    try {
      localStorage.setItem(THEME_MODE_STORAGE_KEY, mode)
    } catch {
    }
    const resolved = resolveTheme(mode)
    applyResolvedTheme(resolved, get().theme)
    set({ themeMode: mode, resolvedTheme: resolved })
  },

  setAutoPlayLast: (enabled) => {
    try {
      localStorage.setItem(AUTO_PLAY_LAST_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ autoPlayLast: enabled })
  },

  setShowTranslation: (enabled) => {
    try {
      localStorage.setItem(SHOW_TRANSLATION_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ showTranslation: enabled })
    if (enabled) {
      const st = get()
      if (
        st.autoTranslateLyricEnabled &&
        st.lyrics.length > 0 &&
        needsLyricTranslation(st.lyrics) &&
        !st.isTranslatingLyric
      ) {
        void st.translateCurrentSongLyrics()
      }
    }
  },

  setShowRomaji: (enabled) => {
    try {
      localStorage.setItem(SHOW_ROMAJI_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ showRomaji: enabled })
  },

  adjustLyricOffset: (deltaSec) => {
    set((s) => ({
      lyricOffsetSec: Number(Math.max(-10, Math.min(10, s.lyricOffsetSec + deltaSec)).toFixed(1)),
    }))
  },

  resetLyricOffset: () => set({ lyricOffsetSec: 0 }),

  setShowSpectrum: (enabled) => {
    try {
      localStorage.setItem(SHOW_SPECTRUM_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ showSpectrum: enabled })
  },

  setAutomixEnabled: (enabled) => {
    try {
      localStorage.setItem(AUTO_MIX_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ automixEnabled: enabled })
  },

  setMvMiniWindowEnabled: (enabled) => {
    try {
      localStorage.setItem(MV_MINI_WINDOW_STORAGE_KEY, String(enabled))
    } catch {
    }
    set({ mvMiniWindowEnabled: enabled })
  },

  setAutoScrapeLyricEnabled: (enabled) => {
    saveAutoScrapeLyricEnabled(enabled)
    set({ autoScrapeLyricEnabled: enabled })
    if (enabled) {
      const st = get()
      if (st.currentSong && st.lyrics.length === 0 && !activePureMusicFlag && !st.isScrapingLyric) {
        void st.scrapeCurrentSongLyrics({ force: false, notify: true })
      }
    }
  },

  setLyricScrapeNotifyEnabled: (enabled) => {
    saveLyricScrapeNotifyEnabled(enabled)
    set({ lyricScrapeNotifyEnabled: enabled })
  },

  setLyricScrapeNotifyMode: (mode) => {
    saveLyricScrapeNotifyMode(mode)
    set({ lyricScrapeNotifyMode: mode })
  },

  setLyricScrapeSources: (sources) => {
    if (!hasScrapableSources(sources)) return
    saveLyricScrapeSources(sources)
    set({ lyricScrapeSources: sources })
  },

  setAutoTranslateLyricEnabled: (enabled) => {
    saveAutoTranslateLyricEnabled(enabled)
    set({ autoTranslateLyricEnabled: enabled })
    if (enabled) {
      const st = get()
      if (
        st.showTranslation &&
        st.lyrics.length > 0 &&
        needsLyricTranslation(st.lyrics) &&
        !st.isTranslatingLyric
      ) {
        void st.translateCurrentSongLyrics()
      }
    }
  },

  scrapeCurrentSongLyrics: async (options) => {
    const force = Boolean(options?.force)
    const allowNotify = options?.notify !== false
    const st = get()
    const targetSong = st.currentSong
    if (!targetSong) return false
    if (!hasScrapableSources(st.lyricScrapeSources)) {
      if (force) showToastMessage('请先在设置中至少启用一个刮削来源')
      return false
    }

    const expectedSeq = force ? ++lyricSessionSeq : lyricSessionSeq
    const expectedSongId = targetSong.id
    const filePath = targetSong.id < 0 ? activeLocalFilePath : null

    set({ isScrapingLyric: true })
    try {
      if (targetSong.id < 0 && get().duration <= 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 90))
        if (lyricSessionSeq !== expectedSeq || get().currentSong?.id !== expectedSongId) {
          return false
        }
      }

      const latest = get()
      const result = await scrapeLyricsForSong(targetSong, {
        filePath,
        durationSec: latest.duration,
        sources: latest.lyricScrapeSources,
        force,
      })

      const currentState = get()
      if (lyricSessionSeq !== expectedSeq || currentState.currentSong?.id !== expectedSongId) {
        return false
      }

      if (result && result.lyrics.length > 0) {
        activePureMusicFlag = false
        set({
          lyrics: result.lyrics,
          isScrapingLyric: false,
          scrapedLyricSource: result.sourceLabel,
        })
        if (allowNotify && (currentState.lyricScrapeNotifyEnabled || force)) {
          dispatchLyricFoundNotification(targetSong, result, currentState.lyricScrapeNotifyMode)
        }
        if (
          !result.hasTranslation &&
          currentState.autoTranslateLyricEnabled &&
          currentState.showTranslation
        ) {
          void get().translateCurrentSongLyrics()
        }
        return true
      }

      set({ isScrapingLyric: false })
      if (force) {
        showToastMessage(`未找到《${targetSong.name}》的可用歌词`)
      }
      return false
    } catch {
      if (lyricSessionSeq === expectedSeq && get().currentSong?.id === expectedSongId) {
        set({ isScrapingLyric: false })
      }
      if (force) {
        showToastMessage('歌词刮削失败，请稍后重试')
      }
      return false
    }
  },

  translateCurrentSongLyrics: async (options) => {
    const manual = Boolean(options?.manual)
    const st = get()
    const targetSong = st.currentSong
    if (!targetSong || st.lyrics.length === 0) return false
    if (!needsLyricTranslation(st.lyrics)) {
      if (manual) showToastMessage('当前歌词已有译文或无需翻译')
      return false
    }
    if (st.isTranslatingLyric) return false

    const expectedSeq = lyricSessionSeq
    const expectedSongId = targetSong.id
    const sourceLyrics = st.lyrics

    set({ isTranslatingLyric: true })
    try {
      const translated = await translateLyricsWithBing(sourceLyrics, String(expectedSongId))
      const latest = get()
      if (lyricSessionSeq !== expectedSeq || latest.currentSong?.id !== expectedSongId) {
        return false
      }
      if (translated && translated.translatedCount > 0) {
        set({
          lyrics: translated.lyrics,
          isTranslatingLyric: false,
        })
        if (manual) {
          if (!latest.showTranslation) {
            latest.setShowTranslation(true)
          }
          showToastMessage(`已通过必应翻译补充 ${translated.translatedCount} 句译文`)
        }
        return true
      }
      set({ isTranslatingLyric: false })
      if (manual) {
        showToastMessage('必应翻译暂未获取到可用译文')
      }
      return false
    } catch {
      if (lyricSessionSeq === expectedSeq && get().currentSong?.id === expectedSongId) {
        set({ isTranslatingLyric: false })
      }
      if (manual) {
        showToastMessage('必应翻译失败，请稍后重试')
      }
      return false
    }
  },

  setIsAutomixing: (isAutomixing) => set({ isAutomixing }),

  pickNextQueueSong: () => {
    const { queue, currentIndex, playMode } = get()
    if (queue.length <= 1 || playMode === 'loop' || currentIndex < 0) return null
    if (playMode === 'shuffle') {
      let nextIdx = currentIndex
      do {
        nextIdx = Math.floor(Math.random() * queue.length)
      } while (nextIdx === currentIndex)
      return queue[nextIdx] ?? null
    }
    return queue[(currentIndex + 1) % queue.length] ?? null
  },

  prepareSongPayload: async (song) => {
    try {
      const resolved = await resolveSongPayload(song.id, get().quality)
      if (!resolved.url) return null
      return {
        song,
        url: resolved.url,
        level: resolved.level,
        br: resolved.br,
        type: resolved.type,
        size: resolved.size,
        sr: resolved.sr,
        lyrics: resolved.lyrics,
        pureMusic: resolved.pureMusic,
        availableQualities: resolved.availableQualities,
      }
    } catch {
      return null
    }
  },

  commitAutoMixTrack: (prepared, currentTime) => {
    const state = get()
    lyricSessionSeq += 1
    activeLocalFilePath = null
    activePureMusicFlag = Boolean(prepared.pureMusic)
    const idx = state.queue.findIndex((s) => s.id === prepared.song.id)
    const nextQueue = idx >= 0 ? state.queue : [prepared.song, ...state.queue]
    const resolvedIdx = idx >= 0 ? idx : 0
    saveLastSession(prepared.song, nextQueue)
    set({
      queue: nextQueue,
      currentIndex: resolvedIdx,
      currentSong: prepared.song,
      audioUrl: prepared.url,
      actualLevel: prepared.level,
      audioInfo: {
        br: prepared.br,
        type: prepared.type,
        size: prepared.size,
        sr: prepared.sr,
      },
      availableQualities: prepared.availableQualities,
      recentHistory: prependRecentSong(state.recentHistory, prepared.song),
      isLoadingUrl: false,
      isPlaying: true,
      currentTime,
      pendingSeekTime: null,
      lyrics: prepared.lyrics,
      isScrapingLyric: false,
      isTranslatingLyric: false,
      scrapedLyricSource: null,
      errorMsg: null,
    })
    if (prepared.lyrics.length === 0 && !prepared.pureMusic && get().autoScrapeLyricEnabled) {
      void get().scrapeCurrentSongLyrics({ force: false, notify: true })
    } else if (
      prepared.lyrics.length > 0 &&
      get().autoTranslateLyricEnabled &&
      get().showTranslation
    ) {
      void get().translateCurrentSongLyrics()
    }
    if (state.adaptiveThemeEnabled) {
      void extractThemeFromCover(getSongCover(prepared.song)).then((theme) => {
        if (get().currentSong?.id !== prepared.song.id || !get().adaptiveThemeEnabled) return
        applyAdaptiveTheme(theme, get().resolvedTheme)
        set({ theme })
      })
    }
  },

  seekTo: (time) => {
    const t = Math.max(0, time)
    set({ currentTime: t, seekTarget: { time: t, nonce: Date.now() } })
  },

  notifyManualSeek: (time) => {
    const t = Math.max(0, time)
    set({ manualSeekEvent: { time: t, nonce: Date.now() + Math.random() } })
  },

  playNext: (song) => {
    const state = get()
    if (state.queue.length === 0 || !state.currentSong) {
      void state.playSong(song, [song])
      return 'played'
    }
    if (state.currentSong.id === song.id) {
      return 'alreadyCurrent'
    }
    const existingIdx = state.queue.findIndex((s) => s.id === song.id)
    const nextQueue = [...state.queue]
    let nextCurrentIdx = state.currentIndex
    if (existingIdx >= 0) {
      nextQueue.splice(existingIdx, 1)
      if (existingIdx < nextCurrentIdx) {
        nextCurrentIdx -= 1
      }
    }
    const insertIdx = Math.min(nextQueue.length, Math.max(0, nextCurrentIdx + 1))
    nextQueue.splice(insertIdx, 0, song)
    saveLastSession(state.currentSong, nextQueue)
    set({ queue: nextQueue, currentIndex: nextCurrentIdx })
    return 'added'
  },

  reorderQueue: (fromIndex, toIndex) => {
    const state = get()
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= state.queue.length ||
      toIndex >= state.queue.length
    ) {
      return
    }
    const nextQueue = [...state.queue]
    const [moved] = nextQueue.splice(fromIndex, 1)
    nextQueue.splice(toIndex, 0, moved)
    let nextCurrentIdx = state.currentIndex
    if (state.currentIndex === fromIndex) {
      nextCurrentIdx = toIndex
    } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
      nextCurrentIdx = state.currentIndex - 1
    } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
      nextCurrentIdx = state.currentIndex + 1
    }
    if (state.currentSong) {
      saveLastSession(state.currentSong, nextQueue)
    }
    set({ queue: nextQueue, currentIndex: nextCurrentIdx })
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.max(0.5, Math.min(2, rate))
    try {
      localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(clamped))
    } catch {
    }
    set({ playbackRate: clamped })
  },

  setSleepTimerMinutes: (minutes) => {
    const ms = Math.max(1, minutes) * 60 * 1000
    set({ sleepTimerMode: 'countdown', sleepTimerEndAt: Date.now() + ms })
  },

  setSleepTimerAfterTrack: () => {
    set({ sleepTimerMode: 'afterTrack', sleepTimerEndAt: null })
  },

  clearSleepTimer: () => {
    set({ sleepTimerMode: 'off', sleepTimerEndAt: null })
  },

  clearSeekTarget: () => set({ seekTarget: null }),

  restoreLastSession: () => {
    const state = get()
    if (!state.autoPlayLast || state.currentSong) return
    const last = loadLastSession()
    if (!last) return
    void state.playSong(last.song, last.queue)
  },

  clearPendingSeek: () => set({ pendingSeekTime: null }),
  clearError: () => set({ errorMsg: null }),
}))

applyResolvedTheme(usePlayerStore.getState().resolvedTheme, usePlayerStore.getState().theme)

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: light)')
  const handleSystemChange = () => {
    const state = usePlayerStore.getState()
    if (state.themeMode !== 'system') return
    const next = resolveTheme('system')
    applyResolvedTheme(next, state.theme)
    usePlayerStore.setState({ resolvedTheme: next })
  }
  mq.addEventListener('change', handleSystemChange)
}
