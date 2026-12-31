import { create } from 'zustand'
import type { PersonalFmModeId, Song } from '../api/types'
import {
  getLocalDateKey,
  normalizeBackgroundFmMode,
  normalizeBackgroundFmRunMode,
  type BackgroundFmDailyStats,
  type BackgroundFmRunMode,
  type BackgroundFmSnapshot,
  type BackgroundFmStatus,
  type RoamedSongRecord,
} from '../core/backgroundFm'

const ENABLED_KEY = 'netease_player_bg_fm_enabled'
const MODE_KEY = 'netease_player_bg_fm_mode'
const RUN_MODE_KEY = 'netease_player_bg_fm_run_mode'
const STATS_PREFIX = 'netease_player_bg_fm_stats_'

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
  }
}

export function loadBackgroundFmDailyStats(userId: number): BackgroundFmDailyStats | null {
  if (!userId) return null
  try {
    const raw = readStorage(`${STATS_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<BackgroundFmDailyStats>
    if (typeof parsed.dateKey !== 'string') return null
    return {
      dateKey: parsed.dateKey,
      totalSeconds:
        typeof parsed.totalSeconds === 'number' && Number.isFinite(parsed.totalSeconds)
          ? Math.max(0, Math.floor(parsed.totalSeconds))
          : 0,
      completedSongs:
        typeof parsed.completedSongs === 'number' && Number.isFinite(parsed.completedSongs)
          ? Math.max(0, Math.floor(parsed.completedSongs))
          : 0,
    }
  } catch {
    return null
  }
}

export function saveBackgroundFmDailyStats(userId: number, stats: BackgroundFmDailyStats): void {
  if (!userId) return
  writeStorage(
    `${STATS_PREFIX}${userId}`,
    JSON.stringify({
      dateKey: stats.dateKey || getLocalDateKey(),
      totalSeconds: Math.max(0, Math.floor(stats.totalSeconds)),
      completedSongs: Math.max(0, Math.floor(stats.completedSongs)),
    }),
  )
}

export interface BackgroundFmActionHandlers {
  skipNext: () => Promise<void>
  trashCurrent: () => Promise<boolean>
  refreshQueue: () => Promise<void>
  retryNow: () => Promise<void>
}

let activeHandlers: BackgroundFmActionHandlers | null = null

export function registerBackgroundFmHandlers(handlers: BackgroundFmActionHandlers | null): void {
  activeHandlers = handlers
}

interface BackgroundFmStoreState {
  enabled: boolean
  fmMode: PersonalFmModeId
  runMode: BackgroundFmRunMode
  status: BackgroundFmStatus
  currentSong: Song | null
  queue: Song[]
  elapsedSec: number
  durationSec: number
  startReported: boolean
  todaySeconds: number
  todaySongs: number
  sessionSeconds: number
  sessionSongs: number
  recentRoamed: RoamedSongRecord[]
  errorMessage: string | null
  retryAt: number | null
  lastReportAt: number | null

  setEnabled: (enabled: boolean) => void
  setFmMode: (mode: PersonalFmModeId) => void
  setRunMode: (mode: BackgroundFmRunMode) => void
  syncSnapshot: (snapshot: BackgroundFmSnapshot) => void
  skipNext: () => Promise<void>
  trashCurrent: () => Promise<boolean>
  refreshQueue: () => Promise<void>
  retryNow: () => Promise<void>
}

const initialEnabled = readStorage(ENABLED_KEY) === 'true'
const initialFmMode = normalizeBackgroundFmMode(readStorage(MODE_KEY))
const initialRunMode = normalizeBackgroundFmRunMode(readStorage(RUN_MODE_KEY))

export const useBackgroundFmStore = create<BackgroundFmStoreState>((set) => ({
  enabled: initialEnabled,
  fmMode: initialFmMode,
  runMode: initialRunMode,
  status: 'idle',
  currentSong: null,
  queue: [],
  elapsedSec: 0,
  durationSec: 0,
  startReported: false,
  todaySeconds: 0,
  todaySongs: 0,
  sessionSeconds: 0,
  sessionSongs: 0,
  recentRoamed: [],
  errorMessage: null,
  retryAt: null,
  lastReportAt: null,

  setEnabled: (enabled) => {
    const next = Boolean(enabled)
    writeStorage(ENABLED_KEY, String(next))
    set({ enabled: next })
  },

  setFmMode: (mode) => {
    const next = normalizeBackgroundFmMode(mode)
    writeStorage(MODE_KEY, next)
    set({ fmMode: next })
  },

  setRunMode: (mode) => {
    const next = normalizeBackgroundFmRunMode(mode)
    writeStorage(RUN_MODE_KEY, next)
    set({ runMode: next })
  },

  syncSnapshot: (snapshot) => {
    set({
      status: snapshot.status,
      currentSong: snapshot.currentSong,
      queue: snapshot.queue,
      elapsedSec: snapshot.elapsedSec,
      durationSec: snapshot.durationSec,
      startReported: snapshot.startReported,
      todaySeconds: snapshot.todaySeconds,
      todaySongs: snapshot.todaySongs,
      sessionSeconds: snapshot.sessionSeconds,
      sessionSongs: snapshot.sessionSongs,
      recentRoamed: snapshot.recentRoamed,
      errorMessage: snapshot.errorMessage,
      retryAt: snapshot.retryAt,
      lastReportAt: snapshot.lastReportAt,
    })
  },

  skipNext: async () => {
    await activeHandlers?.skipNext()
  },

  trashCurrent: async () => {
    if (!activeHandlers) return false
    return activeHandlers.trashCurrent()
  },

  refreshQueue: async () => {
    await activeHandlers?.refreshQueue()
  },

  retryNow: async () => {
    await activeHandlers?.retryNow()
  },
}))
