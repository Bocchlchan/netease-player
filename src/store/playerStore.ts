import { create } from 'zustand'
import { getSongCover, getSongUrl, QUALITY_OPTIONS, type Song } from '../api/netease'
import {
  applyAdaptiveTheme,
  DEFAULT_THEME,
  extractThemeFromCover,
  type AdaptiveTheme,
} from '../core/colorExtractor'
import { getSavedLyricOffset, saveSongLyricOffset } from '../core/lyricOffsetStore'
import { toLocalAssetUrl } from '../tauriBridge'
import { createLyricSession } from './player/lyrics'
import {
  loadLastSession, loadPreferences, loadRecentHistory, prependRecentSong, saveLastSession, savePreference,
} from './player/persistence'
import { createQueueActions } from './player/queue'
import { resolveSongPayload, streamState } from './player/tracks'
import type { PlayerState, PreparedSongPayload, ResolvedTheme, ThemeMode } from './player/types'

export type { PreparedSongPayload, ResolvedTheme, ThemeMode } from './player/types'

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

export const usePlayerStore = create<PlayerState>((set, get) => {
  const preferences = loadPreferences()
  const lyrics = createLyricSession(set, get)
  let trackRequest = 0
  let qualityRequest = 0

  function updateCoverTheme(song: Song) {
    if (!get().adaptiveThemeEnabled) return
    void extractThemeFromCover(getSongCover(song)).then((theme) => {
      if (get().currentSong?.id !== song.id || !get().adaptiveThemeEnabled) return
      applyAdaptiveTheme(theme, get().resolvedTheme)
      set({ theme })
    })
  }

  // AutoMix already owns the incoming deck. Only a normal load should advance trackEpoch.
  function readyTrack(track: PreparedSongPayload) {
    return {
      ...streamState(track),
      ...lyrics.reset(track.lyrics, track.pureMusic),
      availableQualities: track.availableQualities,
      recentHistory: prependRecentSong(get().recentHistory, track.song),
    }
  }

  return {
    ...preferences,
    ...createQueueActions(set, get),
    ...lyrics.reset(),
    ...lyrics.actions,
    resolvedTheme: resolveTheme(preferences.themeMode),
    queue: [],
    currentIndex: -1,
    currentSong: null,
    audioUrl: null,
    isPlaying: false,
    isLoadingUrl: false,
    currentTime: 0,
    duration: 0,
    playMode: 'sequence',
    isHeartbeatMode: false,
    activeFmMode: null,
    songChorus: null,
    recentHistory: loadRecentHistory(),
    lyricOffsetSec: 0,
    isAutomixing: false,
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
    errorMsg: null,

    playSong: async (song, newQueue, options) => {
      const state = get()
      const queue =
        newQueue ??
        (state.queue.some((s) => s.id === song.id) ? state.queue : [song, ...state.queue])
      const index = queue.findIndex((s) => s.id === song.id)
      const isHeartbeatMode = options?.heartbeat ?? (queue === state.queue && state.isHeartbeatMode)
      const activeFmMode =
        options?.fmMode !== undefined
          ? options.fmMode
          : queue === state.queue
            ? state.activeFmMode
            : null
      const autoAdvance = Boolean(options?.autoAdvance)
      const autoPlay = options?.autoPlay !== false
      const consecutiveErrors = options?.consecutiveErrors ?? 0
      const initialTime =
        options?.initialTime !== undefined && Number.isFinite(options.initialTime) && options.initialTime > 0
          ? options.initialTime
          : null
      saveLastSession(song, queue)
      const request = ++trackRequest
      set({
        queue,
        currentIndex: index,
        currentSong: song,
        isHeartbeatMode,
        activeFmMode,
        songChorus: state.songChorus?.songId === song.id ? state.songChorus : null,
        isAutomixing: false,
        trackEpoch: state.trackEpoch + 1,
        isLoadingUrl: true,
        isPlaying: false,
        currentTime: initialTime ?? 0,
        pendingSeekTime: initialTime,
        errorMsg: null,
        ...lyrics.reset(),
        lyricOffsetSec: getSavedLyricOffset(song.id),
        audioUrl: null,
        audioInfo: null,
        actualLevel: null,
        duration: 0,
      })
      updateCoverTheme(song)

      const maxSkips = Math.min(queue.length, 8)
      const canAutoSkip = autoAdvance && queue.length > 1 && consecutiveErrors + 1 < maxSkips

      try {
        const resolved = await resolveSongPayload(song, state.quality)
        if (request !== trackRequest) return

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
        set({
          ...readyTrack({ ...resolved, url: resolved.url }),
          trackEpoch: get().trackEpoch + 1,
          isPlaying: autoPlay,
        })
        lyrics.onTrackReady()
      } catch (err) {
        if (request !== trackRequest) return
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
      const fileUrl = toLocalAssetUrl(filePath)
      trackRequest += 1
      applyAdaptiveTheme(DEFAULT_THEME, get().resolvedTheme)
      set({
        currentSong: {
          id: -Date.now(),
          name: title,
          artists: [{ id: 0, name: artist || '本地文件' }],
          ...(album ? { al: { id: 0, name: album } } : {}),
        },
        isHeartbeatMode: false,
        activeFmMode: null,
        songChorus: null,
        isAutomixing: false,
        trackEpoch: get().trackEpoch + 1,
        audioUrl: fileUrl,
        actualLevel: null,
        audioInfo: { br: 0, type: ext, size, sr: 0 },
        isLoadingUrl: false,
        isPlaying: true,
        currentTime: 0,
        duration: 0,
        pendingSeekTime: null,
        ...lyrics.reset([], false, filePath),
        lyricOffsetSec: getSavedLyricOffset(-1),
        errorMsg: null,
        theme: DEFAULT_THEME,
      })
      lyrics.onTrackReady()
    },

    clearQueue: () => {
      trackRequest += 1
      set({
        queue: [],
        currentIndex: -1,
        currentSong: null,
        audioUrl: null,
        isPlaying: false,
        isLoadingUrl: false,
        isHeartbeatMode: false,
        activeFmMode: null,
        songChorus: null,
        isAutomixing: false,
        trackEpoch: get().trackEpoch + 1,
        currentTime: 0,
        duration: 0,
        actualLevel: null,
        audioInfo: null,
        ...lyrics.reset(),
        pendingSeekTime: null,
        seekTarget: null,
        errorMsg: null,
      })
    },

    appendQueueSongs: (songs) => {
      if (songs.length === 0) return
      const state = get()
      const existingIds = new Set(state.queue.map((s) => s.id))
      const unique = songs.filter((s) => !existingIds.has(s.id))
      if (unique.length === 0) return
      const nextQueue = [...state.queue, ...unique]
      if (state.currentSong) saveLastSession(state.currentSong, nextQueue)
      set({ queue: nextQueue })
    },
    setActiveFmMode: (activeFmMode) => set({ activeFmMode }),
    setSongChorus: (songChorus) => set({ songChorus }),

    togglePlay: () => {
      const { audioUrl, isPlaying } = get()
      if (!audioUrl) return
      set({ isPlaying: !isPlaying })
    },

    setIsPlaying: (playing) => set({ isPlaying: playing }),

    recoverCurrentTrackUrl: async (resumeSec) => {
      const { currentSong, quality } = get()
      if (!currentSong || currentSong.id < 0) return false
      const targetSongId = currentSong.id
      const request = trackRequest
      const safeResume = Number.isFinite(resumeSec) && resumeSec > 0 ? resumeSec : 0
      try {
        const { url, level, br, type, size, sr } = await getSongUrl(targetSongId, quality)
        const latest = get()
        if (request !== trackRequest || latest.quality !== quality) return false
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
      savePreference('volume', clamped)
      set({ volume: clamped })
    },
    setPlayMode: (playMode) => set({ playMode }),

    setQuality: async (quality) => {
      savePreference('quality', quality)
      const { currentSong, currentTime, isPlaying } = get()
      set({ quality, errorMsg: null })
      if (!currentSong || currentSong.id < 0) return

      const request = ++qualityRequest
      const track = trackRequest
      const isCurrent = () => request === qualityRequest && track === trackRequest
      set({ isLoadingUrl: true })
      try {
        const { url, level, br, type, size, sr } = await getSongUrl(currentSong.id, quality)
        if (!isCurrent()) return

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
        if (!isCurrent()) return
        set({
          isLoadingUrl: false,
          errorMsg: err instanceof Error ? err.message : '切换音质失败',
        })
      }
    },

    setDownloadQuality: (downloadQuality) => {
      savePreference('downloadQuality', downloadQuality)
      set({ downloadQuality })
    },

    setAdaptiveThemeEnabled: (enabled) => {
      savePreference('adaptiveThemeEnabled', enabled)
      set({ adaptiveThemeEnabled: enabled })
      const song = get().currentSong
      if (!enabled) {
        applyAdaptiveTheme(DEFAULT_THEME, get().resolvedTheme)
        set({ theme: DEFAULT_THEME })
      } else if (song) {
        updateCoverTheme(song)
      }
    },

    setThemeMode: (mode) => {
      savePreference('themeMode', mode)
      const resolved = resolveTheme(mode)
      applyResolvedTheme(resolved, get().theme)
      set({ themeMode: mode, resolvedTheme: resolved })
    },

    setAutoPlayLast: (enabled) => {
      savePreference('autoPlayLast', enabled)
      set({ autoPlayLast: enabled })
    },
    setShowTranslation: (enabled) => {
      savePreference('showTranslation', enabled)
      set({ showTranslation: enabled })
      if (enabled) lyrics.autoTranslate()
    },
    setShowRomaji: (enabled) => {
      savePreference('showRomaji', enabled)
      set({ showRomaji: enabled })
    },
    setShowSpectrum: (enabled) => {
      savePreference('showSpectrum', enabled)
      set({ showSpectrum: enabled })
    },
    setShowLyricAudioBadge: (enabled) => {
      savePreference('showLyricAudioBadge', enabled)
      set({ showLyricAudioBadge: enabled })
    },
    setShowLyricMemoryBadge: (enabled) => {
      savePreference('showLyricMemoryBadge', enabled)
      set({ showLyricMemoryBadge: enabled })
    },
    setAutomixEnabled: (enabled) => {
      savePreference('automixEnabled', enabled)
      set({ automixEnabled: enabled })
    },
    setMvMiniWindowEnabled: (enabled) => {
      savePreference('mvMiniWindowEnabled', enabled)
      set({ mvMiniWindowEnabled: enabled })
    },
    setAutoScrapeLyricEnabled: (enabled) => {
      savePreference('autoScrapeLyricEnabled', enabled)
      set({ autoScrapeLyricEnabled: enabled })
      if (enabled) lyrics.autoScrape()
    },
    setLyricScrapeNotifyEnabled: (enabled) => {
      savePreference('lyricScrapeNotifyEnabled', enabled)
      set({ lyricScrapeNotifyEnabled: enabled })
    },
    setAutoTranslateLyricEnabled: (enabled) => {
      savePreference('autoTranslateLyricEnabled', enabled)
      set({ autoTranslateLyricEnabled: enabled })
      if (enabled) lyrics.autoTranslate()
    },

    adjustLyricOffset: (deltaSec) => {
      set((s) => {
        const next = Number(Math.max(-10, Math.min(10, s.lyricOffsetSec + deltaSec)).toFixed(1))
        saveSongLyricOffset(s.currentSong?.id && s.currentSong.id > 0 ? s.currentSong.id : -1, next)
        return { lyricOffsetSec: next }
      })
    },

    resetLyricOffset: () => {
      const id = get().currentSong?.id
      saveSongLyricOffset(id && id > 0 ? id : -1, 0)
      set({ lyricOffsetSec: 0 })
    },

    setIsAutomixing: (isAutomixing) => set({ isAutomixing }),

    prepareSongPayload: async (song) => {
      try {
        const resolved = await resolveSongPayload(song, get().quality)
        return resolved.url ? { ...resolved, url: resolved.url } : null
      } catch {
        return null
      }
    },

    commitAutoMixTrack: (prepared, currentTime) => {
      trackRequest += 1
      const state = get()
      const idx = state.queue.findIndex((s) => s.id === prepared.song.id)
      const nextQueue = idx >= 0 ? state.queue : [prepared.song, ...state.queue]
      const resolvedIdx = idx >= 0 ? idx : 0
      saveLastSession(prepared.song, nextQueue)
      set({
        ...readyTrack(prepared),
        lyricOffsetSec: getSavedLyricOffset(prepared.song.id),
        queue: nextQueue,
        currentIndex: resolvedIdx,
        currentSong: prepared.song,
        isPlaying: true,
        currentTime,
        pendingSeekTime: null,
        errorMsg: null,
      })
      lyrics.onTrackReady()
      updateCoverTheme(prepared.song)
    },

    seekTo: (time) => {
      const t = Math.max(0, time)
      set({ currentTime: t, seekTarget: { time: t, nonce: Date.now() } })
    },

    notifyManualSeek: (time) => {
      const t = Math.max(0, time)
      set({ manualSeekEvent: { time: t, nonce: Date.now() + Math.random() } })
    },

    setPlaybackRate: (rate) => {
      const clamped = Math.max(0.5, Math.min(2, rate))
      savePreference('playbackRate', clamped)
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
  }
})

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
