import type { StoreApi } from 'zustand'
import type {
  AudioQualityLevel,
  AudioStreamInfo,
  LocalTrackDetails,
  PersonalFmModeId,
  RecentPlayItem,
  Song,
  SongChorusRange,
} from '../../api/types'
import type { AdaptiveTheme } from '../../core/colorExtractor'
import type { LyricLine } from '../../core/lyricParser'
import type { LyricScrapeSources } from '../../core/lyricScraper'
import type { ResolvedTheme, ThemeMode } from '../../core/themes'
import type { PlayerPreferences, StartupPlayMode } from './persistence'

type PlayMode = 'sequence' | 'loop' | 'shuffle'
export type { ResolvedTheme, StartupPlayMode, ThemeMode }
type SleepTimerMode = 'off' | 'afterTrack' | 'countdown'

interface PlayOptions {
  queueIndex?: number
  heartbeat?: boolean
  fmMode?: PersonalFmModeId | null
  autoAdvance?: boolean
  consecutiveErrors?: number
  initialTime?: number
  autoPlay?: boolean
}

export interface PreparedSongPayload extends AudioStreamInfo {
  song: Song
  url: string
  level: string
  lyricData: Promise<{ lyrics: LyricLine[]; pureMusic: boolean }>
  qualities: Promise<AudioQualityLevel[]>
}

export interface PlayerState extends PlayerPreferences {
  queue: Song[]
  currentIndex: number
  queuedNext: Song | null
  currentSong: Song | null
  audioUrl: string | null
  isPlaying: boolean
  isLoadingUrl: boolean
  currentTime: number
  duration: number
  playMode: PlayMode
  isHeartbeatMode: boolean
  activeFmMode: PersonalFmModeId | null
  songChorus: SongChorusRange | null
  recentHistory: RecentPlayItem[]
  historyUserId: number | null
  markPlayed: () => void
  setHistoryUser: (userId: number | null) => void
  resolvedTheme: ResolvedTheme
  lyricOffsetSec: number
  isScrapingLyric: boolean
  isTranslatingLyric: boolean
  scrapedLyricSource: string | null
  bingTranslated: boolean
  isAutomixing: boolean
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
  appendQueueSongs: (songs: Song[]) => void
  setActiveFmMode: (mode: PersonalFmModeId | null) => void
  setSongChorus: (chorus: SongChorusRange | null) => void
  playLocalFile: (
    filePath: string,
    title: string,
    artist: string,
    ext: string,
    size: number,
    album?: string,
    details?: LocalTrackDetails,
  ) => void
  removeFromQueue: (index: number) => void
  clearQueue: () => void
  setPlaybackRate: (rate: number) => void
  setSleepTimerMinutes: (minutes: number) => void
  setSleepTimerAfterTrack: () => void
  clearSleepTimer: () => void
  togglePlay: () => void
  setIsPlaying: (playing: boolean) => void
  nextSong: (autoAdvance?: boolean, consecutiveErrors?: number) => Promise<void>
  prevSong: () => Promise<void>
  recoverCurrentTrackUrl: (resumeSec: number) => Promise<boolean>
  setCurrentTime: (time: number) => void
  setDuration: (duration: number) => void
  setVolume: (volume: number) => void
  setPlayMode: (mode: PlayMode) => void
  setQuality: (quality: AudioQualityLevel) => Promise<void>
  setDownloadQuality: (quality: AudioQualityLevel) => void
  setAdaptiveThemeEnabled: (enabled: boolean) => void
  setThemeMode: (mode: ThemeMode) => void
  setAutoPlayLast: (enabled: boolean) => void
  setStartupPlayMode: (mode: StartupPlayMode) => void
  setShowTranslation: (enabled: boolean) => void
  setShowRomaji: (enabled: boolean) => void
  adjustLyricOffset: (deltaSec: number) => void
  resetLyricOffset: () => void
  setShowSpectrum: (enabled: boolean) => void
  setShowLyricAudioBadge: (enabled: boolean) => void
  setShowLyricMemoryBadge: (enabled: boolean) => void
  setAutomixEnabled: (enabled: boolean) => void
  setMvMiniWindowEnabled: (enabled: boolean) => void
  setAutoScrapeLyricEnabled: (enabled: boolean) => void
  setPreferWordSyncLyricEnabled: (enabled: boolean) => void
  setLyricScrapeSources: (sources: LyricScrapeSources) => void
  setLyricScrapeNotifyEnabled: (enabled: boolean) => void
  setAutoTranslateLyricEnabled: (enabled: boolean) => void
  setAutoUncensorLyricEnabled: (enabled: boolean) => void
  setTraditionalLyrics: (enabled: boolean) => void
  setAutoCheckinEnabled: (enabled: boolean) => void
  scrapeCurrentSongLyrics: (options?: {
    force?: boolean
    notify?: boolean
    preferWordSync?: boolean
  }) => Promise<boolean>
  translateCurrentSongLyrics: (options?: { manual?: boolean }) => Promise<boolean>
  uncensorCurrentSongLyrics: (options?: { manual?: boolean }) => Promise<boolean>
  setIsAutomixing: (mixing: boolean) => void
  pickNextQueueSong: () => Song | null
  prepareSongPayload: (song: Song) => Promise<PreparedSongPayload | null>
  commitAutoMixTrack: (prepared: PreparedSongPayload, currentTime: number) => void
  seekTo: (time: number) => void
  seekManually: (time: number) => void
  notifyManualSeek: (time: number) => void
  clearSeekTarget: () => void
  restoreLastSession: () => void
  clearPendingSeek: () => void
  clearError: () => void
}

export type PlayerSet = StoreApi<PlayerState>['setState']
export type PlayerGet = StoreApi<PlayerState>['getState']
