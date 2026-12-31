import {
  FM_MODES,
  getSongDurationMs,
  type AudioQualityLevel,
  type PersonalFmModeId,
  type Song,
} from '../api/types'

export type BackgroundFmRunMode = 'always' | 'backgroundOnly'

export type BackgroundFmStatus =
  | 'idle'
  | 'need_login'
  | 'paused_foreground'
  | 'loading'
  | 'roaming'
  | 'error'

export interface RoamedSongRecord {
  song: Song
  reportedSec: number
  finishedAt: number
}

export interface BackgroundFmDailyStats {
  dateKey: string
  totalSeconds: number
  completedSongs: number
}

export interface BackgroundFmSnapshot {
  status: BackgroundFmStatus
  fmMode: PersonalFmModeId
  runMode: BackgroundFmRunMode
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
}

export interface BackgroundFmDeps {
  getPersonalFm: (mode: PersonalFmModeId, limit?: number) => Promise<Song[]>
  getSongUrl?: (id: number, level?: AudioQualityLevel) => Promise<{ url: string | null }>
  reportPlayStart: (id: number, sourceId: string) => Promise<boolean>
  scrobblePlayRecord: (id: number, sourceId: string, timeSec: number) => Promise<boolean>
  trashFmSong?: (id: number) => Promise<boolean>
  getMainPlayingSongId?: () => number | null
  loadDailyStats?: (userId: number) => BackgroundFmDailyStats | null
  saveDailyStats?: (userId: number, stats: BackgroundFmDailyStats) => void
  now?: () => number
}

export interface BackgroundFmConfigPatch {
  enabled?: boolean
  userId?: number | null
  fmMode?: PersonalFmModeId
  runMode?: BackgroundFmRunMode
  isWindowBackground?: boolean
}

const DEFAULT_DURATION_SEC = 180
const MIN_DURATION_SEC = 15
const MAX_DURATION_SEC = 1800
const MAX_TICK_DELTA_SEC = 5
const MIN_PARTIAL_SCROBBLE_SEC = 4
const FM_FETCH_BATCH_SIZE = 3
const PREFETCH_LOW_WATERMARK = 2
const MAX_UNPLAYABLE_SKIPS = 5
const MAX_RECENT_SEEN_IDS = 40
const MAX_RECENT_ROAMED = 12
const RETRY_DELAYS_MS = [8_000, 15_000, 30_000, 60_000] as const

export function normalizeBackgroundFmMode(raw: string | null | undefined): PersonalFmModeId {
  if (raw && FM_MODES.some((item) => item.id === raw)) {
    return raw as PersonalFmModeId
  }
  return 'DEFAULT'
}

export function normalizeBackgroundFmRunMode(raw: string | null | undefined): BackgroundFmRunMode {
  return raw === 'backgroundOnly' ? 'backgroundOnly' : 'always'
}

export function resolveTrackDurationSec(song: Song): number {
  const durationMs = getSongDurationMs(song)
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return DEFAULT_DURATION_SEC
  }
  const sec = Math.round(durationMs / 1000)
  return Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, sec))
}

function getSongSourceId(song: Song): string {
  const albumId = song.al?.id ?? song.album?.id
  return albumId ? String(albumId) : ''
}

export function clampTickDeltaSec(rawDeltaSec: number): number {
  if (!Number.isFinite(rawDeltaSec) || rawDeltaSec <= 0) return 0
  return Math.min(rawDeltaSec, MAX_TICK_DELTA_SEC)
}

export function getLocalDateKey(nowMs = Date.now()): string {
  const d = new Date(nowMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatTrackClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function formatRoamDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0
  if (safe < 60) return `${safe} 秒`
  const totalMinutes = Math.floor(safe / 60)
  if (totalMinutes < 60) return `${totalMinutes} 分钟`
  const hours = Math.floor(totalMinutes / 60)
  const remMinutes = totalMinutes % 60
  return remMinutes > 0 ? `${hours} 小时 ${remMinutes} 分钟` : `${hours} 小时`
}

export function createBackgroundFmController(
  deps: BackgroundFmDeps,
  onChange?: (snapshot: BackgroundFmSnapshot) => void,
) {
  const getNow = () => (deps.now ? deps.now() : Date.now())

  let enabled = false
  let userId: number | null = null
  let fmMode: PersonalFmModeId = 'DEFAULT'
  let runMode: BackgroundFmRunMode = 'always'
  let isWindowBackground = false

  let status: BackgroundFmStatus = 'idle'
  let currentSong: Song | null = null
  let queue: Song[] = []
  let elapsedSec = 0
  let durationSec = 0
  let startReported = false
  let flushedCurrent = false
  let lastTickAt = 0
  let completing = false
  let prefetching = false
  let generation = 0
  let consecutiveFailures = 0
  let errorMessage: string | null = null
  let retryAt: number | null = null
  let lastReportAt: number | null = null

  let dateKey = getLocalDateKey(getNow())
  let todaySeconds = 0
  let todaySongs = 0
  let sessionSeconds = 0
  let sessionSongs = 0
  let recentRoamed: RoamedSongRecord[] = []
  const recentlySeenIds: number[] = []

  function rememberSeen(songId: number) {
    if (!songId || songId <= 0) return
    const existing = recentlySeenIds.indexOf(songId)
    if (existing >= 0) recentlySeenIds.splice(existing, 1)
    recentlySeenIds.push(songId)
    if (recentlySeenIds.length > MAX_RECENT_SEEN_IDS) {
      recentlySeenIds.splice(0, recentlySeenIds.length - MAX_RECENT_SEEN_IDS)
    }
  }

  function ensureTodayStatsFresh(nowMs: number) {
    const today = getLocalDateKey(nowMs)
    if (today !== dateKey) {
      dateKey = today
      todaySeconds = 0
      todaySongs = 0
      if (userId) {
        deps.saveDailyStats?.(userId, { dateKey, totalSeconds: 0, completedSongs: 0 })
      }
    }
  }

  function loadStatsForUser(uid: number | null) {
    const today = getLocalDateKey(getNow())
    dateKey = today
    todaySeconds = 0
    todaySongs = 0
    if (!uid) return
    const stored = deps.loadDailyStats?.(uid)
    if (stored && stored.dateKey === today) {
      todaySeconds = Math.max(0, Math.floor(stored.totalSeconds || 0))
      todaySongs = Math.max(0, Math.floor(stored.completedSongs || 0))
    }
  }

  function persistTodayStats() {
    if (!userId) return
    deps.saveDailyStats?.(userId, {
      dateKey,
      totalSeconds: todaySeconds,
      completedSongs: todaySongs,
    })
  }

  function creditReportedProgress(song: Song, reportedSec: number, completed: boolean, nowMs: number) {
    ensureTodayStatsFresh(nowMs)
    const cleanSec = Math.max(1, Math.round(reportedSec))
    todaySeconds += cleanSec
    sessionSeconds += cleanSec
    if (completed) {
      todaySongs += 1
      sessionSongs += 1
    }
    lastReportAt = nowMs
    recentRoamed = [
      { song, reportedSec: cleanSec, finishedAt: nowMs },
      ...recentRoamed.filter((item) => item.song.id !== song.id || item.finishedAt !== nowMs),
    ].slice(0, MAX_RECENT_ROAMED)
    persistTodayStats()
  }

  function getSnapshot(): BackgroundFmSnapshot {
    return {
      status,
      fmMode,
      runMode,
      currentSong,
      queue: queue.slice(),
      elapsedSec,
      durationSec,
      startReported,
      todaySeconds,
      todaySongs,
      sessionSeconds,
      sessionSongs,
      recentRoamed: recentRoamed.slice(),
      errorMessage,
      retryAt,
      lastReportAt,
    }
  }

  function emit() {
    onChange?.(getSnapshot())
  }

  function shouldActivelyRoam(): boolean {
    if (!enabled || !userId) return false
    if (runMode === 'backgroundOnly' && !isWindowBackground) return false
    return true
  }

  function clearCurrentTrack() {
    currentSong = null
    elapsedSec = 0
    durationSec = 0
    startReported = false
    flushedCurrent = false
    lastTickAt = 0
  }

  function flushCurrentProgress(completed = false) {
    if (!currentSong || flushedCurrent || !userId) return
    const sec = Math.round(elapsedSec)
    if (!completed && sec < MIN_PARTIAL_SCROBBLE_SEC) return
    if (sec <= 0) return
    flushedCurrent = true
    const song = currentSong
    const sourceId = getSongSourceId(song)
    const nowMs = getNow()
    creditReportedProgress(song, sec, completed, nowMs)
    void deps.scrobblePlayRecord(song.id, sourceId, sec).catch(() => {})
  }

  function mergeFetchedSongs(fetched: Song[], allowSeenFallback = true): Song[] {
    const inQueueIds = new Set(queue.map((s) => s.id))
    if (currentSong) inQueueIds.add(currentSong.id)
    const valid = fetched.filter((s) => s && typeof s.id === 'number' && s.id > 0 && Boolean(s.name))
    const seenSet = new Set(recentlySeenIds)
    const fresh = valid.filter((s) => !inQueueIds.has(s.id) && !seenSet.has(s.id))
    if (fresh.length > 0) {
      queue = [...queue, ...fresh]
      return fresh
    }
    if (!allowSeenFallback) return []
    const fallback = valid.filter((s) => !inQueueIds.has(s.id))
    if (fallback.length > 0) {
      queue = [...queue, ...fallback]
      return fallback
    }
    return []
  }

  async function prefetchQueueIfNeeded(expectedGen: number) {
    if (prefetching || queue.length > PREFETCH_LOW_WATERMARK || !shouldActivelyRoam()) return
    prefetching = true
    const targetMode = fmMode
    try {
      const more = await deps.getPersonalFm(targetMode, FM_FETCH_BATCH_SIZE)
      if (expectedGen !== generation || targetMode !== fmMode || !shouldActivelyRoam()) return
      mergeFetchedSongs(more, true)
      emit()
    } catch {
    } finally {
      prefetching = false
    }
  }

  function scheduleRetry(message: string) {
    const idx = Math.min(consecutiveFailures, RETRY_DELAYS_MS.length - 1)
    const delayMs = RETRY_DELAYS_MS[idx]
    consecutiveFailures += 1
    status = 'error'
    errorMessage = message
    retryAt = getNow() + delayMs
    lastTickAt = 0
    emit()
  }

  async function startNextTrack(expectedGen: number): Promise<void> {
    if (expectedGen !== generation || !shouldActivelyRoam()) return
    clearCurrentTrack()
    status = 'loading'
    errorMessage = null
    retryAt = null
    emit()

    let skippedUnplayable = 0

    while (expectedGen === generation && shouldActivelyRoam()) {
      if (queue.length === 0) {
        try {
          const fetched = await deps.getPersonalFm(fmMode, FM_FETCH_BATCH_SIZE)
          if (expectedGen !== generation || !shouldActivelyRoam()) return
          const added = mergeFetchedSongs(fetched, true)
          if (added.length === 0 && queue.length === 0) {
            scheduleRetry('暂未获取到漫游曲目，稍后自动重试')
            return
          }
        } catch (err) {
          if (expectedGen !== generation || !shouldActivelyRoam()) return
          const msg = err instanceof Error && err.message ? err.message : '获取漫游歌单失败，稍后自动重试'
          scheduleRetry(msg)
          return
        }
      }

      const mainId = deps.getMainPlayingSongId?.() ?? null
      let pickIdx = 0
      if (mainId && queue.length > 1) {
        const altIdx = queue.findIndex((s) => s.id !== mainId)
        if (altIdx >= 0) pickIdx = altIdx
      }
      const [candidate] = queue.splice(pickIdx, 1)
      if (!candidate) continue

      rememberSeen(candidate.id)

      if (deps.getSongUrl) {
        try {
          const res = await deps.getSongUrl(candidate.id, 'standard')
          if (expectedGen !== generation || !shouldActivelyRoam()) return
          if (!res?.url) {
            skippedUnplayable += 1
            if (skippedUnplayable >= MAX_UNPLAYABLE_SKIPS) {
              scheduleRetry('连续多首漫游曲目暂无可用音源，稍后自动重试')
              return
            }
            continue
          }
        } catch (err) {
          if (expectedGen !== generation || !shouldActivelyRoam()) return
          const msg = err instanceof Error && err.message ? err.message : '校验漫游音源失败，稍后自动重试'
          scheduleRetry(msg)
          return
        }
      }

      consecutiveFailures = 0
      currentSong = candidate
      durationSec = resolveTrackDurationSec(candidate)
      elapsedSec = 0
      startReported = false
      flushedCurrent = false
      lastTickAt = getNow()
      status = 'roaming'
      errorMessage = null
      retryAt = null
      emit()

      if (queue.length <= PREFETCH_LOW_WATERMARK) {
        void prefetchQueueIfNeeded(expectedGen)
      }
      return
    }
  }

  async function configure(patch: BackgroundFmConfigPatch): Promise<void> {
    const prevEnabled = enabled
    const prevUserId = userId
    const prevFmMode = fmMode
    const prevRunMode = runMode
    const prevBg = isWindowBackground

    const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : enabled
    const nextUserId = patch.userId !== undefined ? patch.userId : userId
    const nextFmMode = patch.fmMode !== undefined ? normalizeBackgroundFmMode(patch.fmMode) : fmMode
    const nextRunMode =
      patch.runMode !== undefined ? normalizeBackgroundFmRunMode(patch.runMode) : runMode
    const nextBg =
      patch.isWindowBackground !== undefined ? Boolean(patch.isWindowBackground) : isWindowBackground

    const accountChanged = nextUserId !== prevUserId
    const modeChanged = nextFmMode !== prevFmMode
    const enabledChanged = nextEnabled !== prevEnabled
    const runModeChanged = nextRunMode !== prevRunMode
    const bgChanged = nextBg !== prevBg

    if (!accountChanged && !modeChanged && !enabledChanged && !runModeChanged && !bgChanged) {
      return
    }

    if (!accountChanged && (enabledChanged && !nextEnabled || modeChanged)) {
      flushCurrentProgress(false)
    }

    enabled = nextEnabled
    userId = nextUserId
    fmMode = nextFmMode
    runMode = nextRunMode
    isWindowBackground = nextBg

    if (accountChanged) {
      generation += 1
      clearCurrentTrack()
      queue = []
      recentlySeenIds.length = 0
      recentRoamed = []
      sessionSeconds = 0
      sessionSongs = 0
      consecutiveFailures = 0
      errorMessage = null
      retryAt = null
      lastReportAt = null
      loadStatsForUser(userId)
    }

    if (!enabled) {
      generation += 1
      clearCurrentTrack()
      queue = []
      consecutiveFailures = 0
      status = 'idle'
      errorMessage = null
      retryAt = null
      emit()
      return
    }

    if (!userId) {
      generation += 1
      clearCurrentTrack()
      queue = []
      consecutiveFailures = 0
      status = 'need_login'
      errorMessage = null
      retryAt = null
      emit()
      return
    }

    if (modeChanged) {
      generation += 1
      clearCurrentTrack()
      queue = []
      recentlySeenIds.length = 0
      consecutiveFailures = 0
      errorMessage = null
      retryAt = null
    }

    if (!shouldActivelyRoam()) {
      if (status === 'loading' || status === 'error') {
        generation += 1
      }
      status = 'paused_foreground'
      lastTickAt = 0
      errorMessage = null
      retryAt = null
      emit()
      return
    }

    if (currentSong && status === 'paused_foreground') {
      status = 'roaming'
      lastTickAt = getNow()
      errorMessage = null
      retryAt = null
      emit()
      return
    }

    if (status === 'roaming' && currentSong && !modeChanged && !accountChanged) {
      emit()
      return
    }

    if (status === 'loading' && !modeChanged && !accountChanged) {
      return
    }

    const gen = ++generation
    await startNextTrack(gen)
  }

  async function tick(nowMs = getNow()): Promise<void> {
    if (!shouldActivelyRoam()) return
    ensureTodayStatsFresh(nowMs)

    if (status === 'error' && retryAt !== null && nowMs >= retryAt) {
      const gen = ++generation
      await startNextTrack(gen)
      return
    }

    if (status !== 'roaming' || !currentSong || completing) return

    if (lastTickAt <= 0) {
      lastTickAt = nowMs
      return
    }

    const delta = clampTickDeltaSec((nowMs - lastTickAt) / 1000)
    lastTickAt = nowMs
    if (delta <= 0) return

    elapsedSec = Math.min(durationSec, elapsedSec + delta)

    if (!startReported && elapsedSec >= 1) {
      startReported = true
      const song = currentSong
      void deps.reportPlayStart(song.id, getSongSourceId(song)).catch(() => {})
    }

    if (elapsedSec >= durationSec) {
      completing = true
      const gen = generation
      try {
        flushCurrentProgress(true)
        clearCurrentTrack()
        emit()
      } finally {
        completing = false
      }
      if (gen === generation && shouldActivelyRoam()) {
        await startNextTrack(gen)
      }
      return
    }

    emit()
  }

  async function skipNext(): Promise<void> {
    if (!enabled || !userId) return
    flushCurrentProgress(false)
    const gen = ++generation
    clearCurrentTrack()
    if (!shouldActivelyRoam()) {
      status = 'paused_foreground'
      emit()
      return
    }
    await startNextTrack(gen)
  }

  async function trashCurrent(): Promise<boolean> {
    if (!enabled || !userId || !currentSong) return false
    const targetId = currentSong.id
    let trashed = false
    if (deps.trashFmSong) {
      try {
        trashed = await deps.trashFmSong(targetId)
      } catch {
        trashed = false
      }
    }
    const gen = ++generation
    clearCurrentTrack()
    if (!shouldActivelyRoam()) {
      status = 'paused_foreground'
      emit()
      return trashed
    }
    await startNextTrack(gen)
    return trashed
  }

  async function refreshQueue(): Promise<void> {
    if (!enabled || !userId) return
    if (!shouldActivelyRoam()) {
      queue = []
      emit()
      return
    }
    if (!currentSong || status === 'error') {
      queue = []
      const gen = ++generation
      await startNextTrack(gen)
      return
    }
    const expectedGen = generation
    const targetMode = fmMode
    try {
      const fetched = await deps.getPersonalFm(targetMode, FM_FETCH_BATCH_SIZE)
      if (expectedGen !== generation || targetMode !== fmMode || !shouldActivelyRoam()) return
      queue = []
      mergeFetchedSongs(fetched, true)
      emit()
    } catch {
    }
  }

  async function retryNow(): Promise<void> {
    if (!shouldActivelyRoam()) return
    consecutiveFailures = 0
    const gen = ++generation
    await startNextTrack(gen)
  }

  function flushForUnload() {
    flushCurrentProgress(false)
  }

  function dispose() {
    generation += 1
    clearCurrentTrack()
    queue = []
  }

  return {
    getSnapshot,
    configure,
    tick,
    skipNext,
    trashCurrent,
    refreshQueue,
    retryNow,
    flushForUnload,
    dispose,
  }
}
