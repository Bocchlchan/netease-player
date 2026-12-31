import { create } from 'zustand'
import { getSongCover, QUALITY_OPTIONS, type Song } from '../api/netease'
import {
  applyAdaptiveTheme,
  DEFAULT_THEME,
  extractThemeFromCover,
  type AdaptiveTheme,
} from '../core/colorExtractor'
import { getSavedLyricOffset, localOffsetKey, saveSongLyricOffset } from '../core/lyricOffsetStore'
import { toLocalAssetUrl, toLocalCoverUrl } from '../tauriBridge'
import { createLyricSession } from './player/lyrics'
import {
  clearLastSession, loadLastPlaying, loadLastPosition, loadLastSession, loadPreferences,
  loadRecentHistory, prependRecentSong, saveLastPlaying, saveLastPosition, saveLastSession,
  saveLyricScrapeSources, savePreference, updateRecentSongMetadata,
} from './player/persistence'
import { resolveThemeAttr, resolveThemePolarity } from '../core/themes'
import { canAutoMix, createQueueActions, queuePosition } from './player/queue'
import { availableLevels, hydrateSongMetadata, resolveSongPayload, resolveSongUrlWithUnblock, streamState } from './player/tracks'
import type { PlayerState, PreparedSongPayload, ResolvedTheme, StartupPlayMode, ThemeMode } from './player/types'

export type { PreparedSongPayload, ResolvedTheme, StartupPlayMode, ThemeMode } from './player/types'

function isSystemLight(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches)
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return resolveThemePolarity(mode, isSystemLight())
}

function applyResolvedTheme(mode: ThemeMode, resolved: ResolvedTheme, adaptiveTheme?: AdaptiveTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = resolveThemeAttr(mode, isSystemLight())
  document.documentElement.dataset.themeBase = resolved
  document.documentElement.style.colorScheme = resolved
  if (adaptiveTheme) {
    applyAdaptiveTheme(adaptiveTheme, resolved)
  }
}

export function playShuffled(songs: Song[]) {
  if (!songs.length) return
  const { setPlayMode, playSong } = usePlayerStore.getState()
  const queueIndex = Math.floor(Math.random() * songs.length)
  setPlayMode('shuffle')
  void playSong(songs[queueIndex], songs, { queueIndex })
}

export const usePlayerStore = create<PlayerState>((set, get) => {
  const preferences = loadPreferences()
  const lyrics = createLyricSession(set, get)
  let trackRequest = 0
  let coverRequest = 0
  let playWhenReady = false

  function updateCoverTheme(song: Song) {
    if (!get().adaptiveThemeEnabled) return
    void extractThemeFromCover(getSongCover(song)).then((theme) => {
      if (get().currentSong !== song || !get().adaptiveThemeEnabled) return
      applyAdaptiveTheme(theme, get().resolvedTheme)
      set({ theme })
    })
  }

  function hydrateMissingCover(song: Song, request: number) {
    if (!song.id || song.id <= 0 || getSongCover(song)) return
    void hydrateSongMetadata(song).then((hydrated) => {
      if (!hydrated || request !== coverRequest) return
      const state = get()
      if (!state.currentSong || state.currentSong.id !== song.id || getSongCover(state.currentSong)) return
      const queue = state.queue.map((item, idx) =>
        idx === state.currentIndex && item.id === song.id ? hydrated : item,
      )
      const nextDuration =
        state.duration <= 0 && (hydrated.dt ?? hydrated.duration ?? 0) > 0
          ? (hydrated.dt ?? hydrated.duration ?? 0) / 1000
          : state.duration
      const recentHistory = updateRecentSongMetadata(
        state.recentHistory,
        hydrated,
        state.historyUserId,
      )
      set({
        currentSong: hydrated,
        queue,
        duration: nextDuration,
        recentHistory,
      })
      saveLastSession(hydrated, queue, state.currentIndex)
      updateCoverTheme(hydrated)
    })
  }

  let metadataRequest = 0
  let recorded = false

  function loadDetails(track: Awaited<ReturnType<typeof resolveSongPayload>>) {
    const request = ++metadataRequest
    void track.qualities.then((available) => {
      if (metadataRequest !== request) return
      set({ availableQualities: availableLevels(available, get().actualLevel) })
    })
    void track.lyricData.then(({ lyrics: lines, pureMusic }) => {
      if (metadataRequest !== request || get().isScrapingLyric || get().scrapedLyricSource) return
      set(lyrics.reset(lines, pureMusic))
      if (track.url) void lyrics.onTrackReady()
    })
  }

  function readyTrack(track: PreparedSongPayload) {
    recorded = false
    return {
      ...streamState(track),
      ...lyrics.reset(),
      availableQualities: availableLevels([], track.level),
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
    queuedNext: null,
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
    recentHistory: loadRecentHistory(null),
    historyUserId: null,
    markPlayed: () => {
      const { currentSong, isPlaying, audioUrl, recentHistory, historyUserId } = get()
      if (recorded || !isPlaying || !audioUrl || !currentSong || currentSong.id <= 0) return
      recorded = true
      set({ recentHistory: prependRecentSong(recentHistory, currentSong, historyUserId) })
    },
    setHistoryUser: (userId) => {
      if (get().historyUserId !== userId) {
        set({ historyUserId: userId, recentHistory: loadRecentHistory(userId) })
      }
    },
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
      const requested = newQueue ?? state.queue
      const found = queuePosition(requested, song, options?.queueIndex)
      const queue = found < 0 ? [song, ...requested] : requested
      const index = Math.max(0, found)
      const isHeartbeatMode = options?.heartbeat ?? (queue === state.queue && state.isHeartbeatMode)
      const activeFmMode =
        options?.fmMode !== undefined
          ? options.fmMode
          : queue === state.queue
            ? state.activeFmMode
            : null
      const autoAdvance = Boolean(options?.autoAdvance)
      playWhenReady = options?.autoPlay !== false
      const consecutiveErrors = options?.consecutiveErrors ?? 0
      const initialTime =
        options?.initialTime !== undefined && Number.isFinite(options.initialTime) && options.initialTime > 0
          ? options.initialTime
          : null
      metadataRequest++
      saveLastSession(song, queue, index)
      saveLastPosition(song.id, initialTime ?? 0)
      const request = ++trackRequest
      const coverId = ++coverRequest
      set({
        queue,
        currentIndex: index,
        queuedNext: null,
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
        seekTarget: null,
        errorMsg: null,
        ...lyrics.reset(),
        lyricOffsetSec: getSavedLyricOffset(song.id),
        audioUrl: null,
        audioInfo: null,
        actualLevel: null,
        duration: (song.dt ?? song.duration ?? 0) > 0 ? (song.dt ?? song.duration ?? 0) / 1000 : 0,
      })
      updateCoverTheme(song)
      hydrateMissingCover(song, coverId)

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
            availableQualities: [],
            isLoadingUrl: false,
            isPlaying: false,
            errorMsg: `《${song.name}》暂无可用播放地址（可能需要登录或 VIP 权限）`,
          })
          loadDetails(resolved)
          return
        }
        saveLastPlaying(playWhenReady)
        set({
          ...readyTrack({ ...resolved, url: resolved.url }),
          trackEpoch: get().trackEpoch + 1,
          isPlaying: playWhenReady,
        })
        loadDetails(resolved)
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

    playLocalFile: (filePath, title, artist, ext, size, album, details = {}) => {
      const fileUrl = toLocalAssetUrl(filePath)
      const picUrl = details.hasCover ? toLocalCoverUrl(filePath, size) : details.coverUrl
      const publishTime = details.date ? Date.parse(details.date) : NaN
      const song: Song = {
        id: -Date.now(),
        neteaseId: details.songId,
        name: title,
        artists: [{ id: details.artistId ?? 0, name: artist || '本地文件' }],
        al: album || picUrl ? { id: details.albumId ?? 0, name: album ?? '', picUrl } : undefined,
        dt: details.durationMs,
        no: details.track,
        publishTime: Number.isFinite(publishTime) ? publishTime : undefined,
      }
      trackRequest += 1
      coverRequest += 1
      metadataRequest++
      applyResolvedTheme(get().themeMode, get().resolvedTheme, DEFAULT_THEME)
      set({
        currentIndex: -1,
        queuedNext: null,
        currentSong: song,
        isHeartbeatMode: false,
        activeFmMode: null,
        songChorus: null,
        isAutomixing: false,
        trackEpoch: get().trackEpoch + 1,
        audioUrl: fileUrl,
        actualLevel: details.level || null,
        audioInfo: {
          br: details.br ?? 0, type: ext, size, sr: details.sr ?? 0, bitDepth: details.bitDepth,
        },
        isLoadingUrl: false,
        isPlaying: true,
        currentTime: 0,
        duration: (details.durationMs ?? 0) / 1000,
        pendingSeekTime: null,
        seekTarget: null,
        ...lyrics.reset([], false, filePath),
        lyricOffsetSec: getSavedLyricOffset(localOffsetKey(filePath)),
        errorMsg: null,
        theme: DEFAULT_THEME,
      })
      if (picUrl) updateCoverTheme(song)
      void lyrics.onTrackReady(details.hasLyrics)
    },

    clearQueue: () => {
      trackRequest += 1
      coverRequest += 1
      metadataRequest++
      clearLastSession()
      set({
        queue: [],
        currentIndex: -1,
        queuedNext: null,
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
      const unique = songs.filter((song) => {
        if (existingIds.has(song.id)) return false
        existingIds.add(song.id)
        return true
      })
      if (unique.length === 0) return
      const nextQueue = [...state.queue, ...unique]
      if (state.currentSong) saveLastSession(state.currentSong, nextQueue, state.currentIndex)
      set({ queue: nextQueue })
    },
    setActiveFmMode: (activeFmMode) => set({ activeFmMode }),
    setSongChorus: (songChorus) => set({ songChorus }),

    togglePlay: () => {
      const { audioUrl, isPlaying } = get()
      if (!audioUrl) return
      const next = !isPlaying
      saveLastPlaying(next)
      set({ isPlaying: next })
    },

    setIsPlaying: (playing) => {
      const state = get()
      if (state.isLoadingUrl && !state.audioUrl) playWhenReady = playing
      if (state.currentSong && state.currentSong.id > 0 && !state.isLoadingUrl) saveLastPlaying(playing)
      set({ isPlaying: playing })
    },

    recoverCurrentTrackUrl: async (resumeSec) => {
      const { currentSong, quality } = get()
      if (!currentSong || currentSong.id < 0 || get().isLoadingUrl) return false
      const request = ++trackRequest
      const initialTime = get().currentTime
      const safeResume = Number.isFinite(resumeSec) && resumeSec > 0 ? resumeSec : 0
      try {
        const { url, level, br, type, size, sr, isPreview, source } = (await resolveSongUrlWithUnblock(currentSong, quality)) as {
          url: string | null; level: string; br: number; type: string; size: number; sr: number; isPreview: boolean; source?: string
        }
        const latest = get()
        if (request !== trackRequest || latest.quality !== quality) return false
        if (!url) return false
        set({
          audioUrl: url,
          actualLevel: level,
          audioInfo: { br, type, size, sr, isPreview, ...(source ? { source } : {}) },
          isAutomixing: false,
          trackEpoch: latest.trackEpoch + 1,
          isLoadingUrl: false,
          pendingSeekTime: initialTime === latest.currentTime ? safeResume : latest.currentTime,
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
      set({ quality, errorMsg: null })
      const { currentSong, currentTime, isLoadingUrl, audioUrl, playSong, queue } = get()
      if (!currentSong || currentSong.id < 0) return
      if (!audioUrl) {
        return playSong(currentSong, queue, { queueIndex: get().currentIndex, autoPlay: !isLoadingUrl || playWhenReady, initialTime: currentTime })
      }
      const request = ++trackRequest
      set({ isLoadingUrl: true })
      try {
        const { url, level, br, type, size, sr, isPreview, source } = (await resolveSongUrlWithUnblock(currentSong, quality)) as {
          url: string | null; level: string; br: number; type: string; size: number; sr: number; isPreview: boolean; source?: string
        }
        if (request !== trackRequest) return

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
          audioInfo: { br, type, size, sr, isPreview, ...(source ? { source } : {}) },
          isAutomixing: false,
          trackEpoch: get().trackEpoch + 1,
          isLoadingUrl: false,
          pendingSeekTime: get().currentTime,
          errorMsg: downgradedMsg,
        })
      } catch (err) {
        if (request !== trackRequest) return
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
      applyResolvedTheme(mode, resolved, get().theme)
      set({ themeMode: mode, resolvedTheme: resolved })
    },

    setAutoPlayLast: (enabled) => {
      const startupPlayMode: StartupPlayMode = enabled ? 'always' : 'never'
      savePreference('autoPlayLast', enabled)
      savePreference('startupPlayMode', startupPlayMode)
      set({ autoPlayLast: enabled, startupPlayMode })
    },
    setStartupPlayMode: (mode) => {
      const autoPlayLast = mode === 'always'
      savePreference('startupPlayMode', mode)
      savePreference('autoPlayLast', autoPlayLast)
      set({ startupPlayMode: mode, autoPlayLast })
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
    setPreferWordSyncLyricEnabled: (enabled) => {
      savePreference('preferWordSyncLyricEnabled', enabled)
      set({ preferWordSyncLyricEnabled: enabled })
      if (enabled) lyrics.autoScrape()
    },
    setLyricScrapeSources: (sources) => {
      saveLyricScrapeSources(sources)
      set({ lyricScrapeSources: sources })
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
    setAutoUncensorLyricEnabled: (enabled) => {
      savePreference('autoUncensorLyricEnabled', enabled)
      set({ autoUncensorLyricEnabled: enabled })
      if (enabled) lyrics.autoUncensor()
      else lyrics.revertUncensor()
    },
    setTraditionalLyrics: (enabled) => {
      savePreference('traditionalLyrics', enabled)
      set({ traditionalLyrics: enabled })
    },
    setAutoCheckinEnabled: (enabled) => {
      savePreference('autoCheckinEnabled', enabled)
      set({ autoCheckinEnabled: enabled })
    },

    adjustLyricOffset: (deltaSec) => {
      set((s) => {
        const next = Number(Math.max(-10, Math.min(10, s.lyricOffsetSec + deltaSec)).toFixed(1))
        saveSongLyricOffset(lyrics.offsetKey(), next)
        return { lyricOffsetSec: next }
      })
    },

    resetLyricOffset: () => {
      saveSongLyricOffset(lyrics.offsetKey(), 0)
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
      const state = get()
      if (!canAutoMix(state, prepared.song.id)) return
      const next = (state.currentIndex + 1) % state.queue.length
      const idx = state.playMode === 'sequence'
        ? next
        : state.queue.findIndex((item, i) => i !== state.currentIndex && item === prepared.song)
      if (idx < 0) return
      trackRequest += 1
      const coverId = ++coverRequest
      saveLastSession(prepared.song, state.queue, idx)
      saveLastPosition(prepared.song.id, currentTime)
      set({
        ...readyTrack(prepared),
        lyricOffsetSec: getSavedLyricOffset(prepared.song.id),
        currentIndex: idx,
        queuedNext: null,
        currentSong: prepared.song,
        isPlaying: true,
        currentTime,
        pendingSeekTime: null,
        errorMsg: null,
      })
      loadDetails(prepared)
      get().markPlayed()
      updateCoverTheme(prepared.song)
      hydrateMissingCover(prepared.song, coverId)
    },

    seekTo: (time) => {
      const t = Math.max(0, time)
      const { audioUrl, isLoadingUrl, pendingSeekTime, currentSong } = get()
      if (currentSong && currentSong.id > 0) saveLastPosition(currentSong.id, t)
      if (pendingSeekTime !== null || (!audioUrl && isLoadingUrl)) {
        set({ currentTime: t, pendingSeekTime: t })
      } else {
        set({ currentTime: t, seekTarget: { time: t, nonce: Date.now() } })
      }
    },

    seekManually: (time) => {
      get().seekTo(time)
      get().notifyManualSeek(time)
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
      if (state.currentSong) return
      const last = loadLastSession()
      if (!last) return
      const initialTime = loadLastPosition(last.song.id)
      const autoPlay =
        state.startupPlayMode === 'always'
          ? true
          : state.startupPlayMode === 'never'
            ? false
            : loadLastPlaying()
      void state.playSong(last.song, last.queue, {
        autoPlay,
        queueIndex: last.currentIndex,
        ...(initialTime > 0 ? { initialTime } : {}),
      })
    },

    clearPendingSeek: () => set({ pendingSeekTime: null }),
    clearError: () => set({ errorMsg: null }),
  }
})

applyResolvedTheme(
  usePlayerStore.getState().themeMode,
  usePlayerStore.getState().resolvedTheme,
  usePlayerStore.getState().theme,
)

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: light)')
  const handleSystemChange = () => {
    const state = usePlayerStore.getState()
    if (state.themeMode !== 'system') return
    const next = resolveTheme('system')
    applyResolvedTheme('system', next, state.theme)
    usePlayerStore.setState({ resolvedTheme: next })
  }
  mq.addEventListener('change', handleSystemChange)
}
