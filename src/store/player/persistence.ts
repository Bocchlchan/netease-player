import { getSongCover, QUALITY_OPTIONS, type AudioQualityLevel, type RecentPlayItem, type Song } from '../../api/types'
import type { LyricScrapeSources, LyricScrapeNotifyMode } from '../../core/lyricScraper'
import { normalizeThemeMode } from '../../core/themes'
import type { ViewMode } from '../../types/view'

export type StartupPlayMode = 'remember' | 'always' | 'never'

// Keep the on-disk keys stable across versions.
const keys = {
  quality: 'quality_level',
  downloadQuality: 'download_quality_level',
  volume: 'volume',
  playbackRate: 'playback_rate',
  adaptiveThemeEnabled: 'adaptive_theme',
  themeMode: 'theme_mode',
  autoPlayLast: 'auto_play_last',
  startupPlayMode: 'startup_play_mode',
  showTranslation: 'show_translation',
  showRomaji: 'show_romaji',
  showSpectrum: 'show_spectrum',
  showLyricAudioBadge: 'show_lyric_audio_badge',
  showLyricMemoryBadge: 'show_lyric_memory_badge',
  automixEnabled: 'automix',
  mvMiniWindowEnabled: 'mv_mini_window',
  autoScrapeLyricEnabled: 'auto_scrape_lyric',
  preferWordSyncLyricEnabled: 'prefer_word_sync_lyric',
  lyricScrapeNotifyEnabled: 'lyric_scrape_notify',
  autoTranslateLyricEnabled: 'auto_translate_lyric',
  autoUncensorLyricEnabled: 'auto_uncensor_lyric',
  traditionalLyrics: 'traditional_lyrics',
  autoCheckinEnabled: 'auto_checkin',
}

function read(key: string) {
  try {
    return localStorage.getItem('netease_player_' + key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem('netease_player_' + key, value)
    return true
  } catch {
    // Playback must still work when storage is unavailable or full.
    return false
  }
}

function readQuality(key: string, fallback: AudioQualityLevel): AudioQualityLevel {
  const value = read(key)
  return QUALITY_OPTIONS.find((q) => q.value === value)?.value ?? fallback
}

function readLyricSources(): LyricScrapeSources {
  let sources: Partial<LyricScrapeSources> = {}
  try {
    sources = JSON.parse(read('lyric_scrape_sources') ?? '{}') ?? {}
  } catch {
    // Fall back to all providers when a saved value is invalid.
  }
  return {
    local: sources.local !== false,
    amll: sources.amll !== false,
    netease: sources.netease !== false,
    qq: sources.qq !== false,
    kugou: sources.kugou !== false,
    kuwo: sources.kuwo !== false,
    lrclib: sources.lrclib !== false,
    youtube: sources.youtube !== false,
  }
}

export function saveLyricScrapeSources(sources: LyricScrapeSources): void {
  write('lyric_scrape_sources', JSON.stringify(sources))
}

export function loadPreferences() {
  const volume = Number(read(keys.volume) ?? 0.8)
  const rate = Number(read(keys.playbackRate))
  const themeMode = normalizeThemeMode(read(keys.themeMode))
  const notify = read('lyric_scrape_notify_mode')
  const lyricScrapeNotifyMode: LyricScrapeNotifyMode =
    notify === 'app' || notify === 'system' ? notify : 'smart'
  const legacyAutoPlayRaw = read(keys.autoPlayLast) ?? read('auto_play_liked')
  const rawStartupMode = read(keys.startupPlayMode)
  const startupPlayMode: StartupPlayMode =
    rawStartupMode === 'remember' || rawStartupMode === 'always' || rawStartupMode === 'never'
      ? rawStartupMode
      : legacyAutoPlayRaw === 'true'
        ? 'always'
        : legacyAutoPlayRaw === 'false'
          ? 'never'
          : 'remember'
  return {
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.8,
    playbackRate: rate >= 0.5 && rate <= 2 ? rate : 1,
    quality: readQuality(keys.quality, 'exhigh'),
    downloadQuality: readQuality(keys.downloadQuality, 'lossless'),
    themeMode,
    adaptiveThemeEnabled: read(keys.adaptiveThemeEnabled) !== 'false',
    autoPlayLast: legacyAutoPlayRaw === 'true',
    startupPlayMode,
    showTranslation: read(keys.showTranslation) !== 'false',
    showRomaji: read(keys.showRomaji) === 'true',
    showSpectrum: read(keys.showSpectrum) !== 'false',
    showLyricAudioBadge: read(keys.showLyricAudioBadge) !== 'false',
    showLyricMemoryBadge: read(keys.showLyricMemoryBadge) !== 'false',
    automixEnabled: read(keys.automixEnabled) !== 'false',
    mvMiniWindowEnabled: read(keys.mvMiniWindowEnabled) !== 'false',
    autoScrapeLyricEnabled: read(keys.autoScrapeLyricEnabled) !== 'false',
    preferWordSyncLyricEnabled: read(keys.preferWordSyncLyricEnabled) !== 'false',
    lyricScrapeNotifyEnabled: read(keys.lyricScrapeNotifyEnabled) !== 'false',
    autoTranslateLyricEnabled: read(keys.autoTranslateLyricEnabled) !== 'false',
    autoUncensorLyricEnabled: read(keys.autoUncensorLyricEnabled) !== 'false',
    traditionalLyrics: read(keys.traditionalLyrics) === 'true',
    autoCheckinEnabled: read(keys.autoCheckinEnabled) === 'true',
    lyricScrapeNotifyMode,
    lyricScrapeSources: readLyricSources(),
  }
}

export type PlayerPreferences = ReturnType<typeof loadPreferences>

export function savePreference<K extends keyof typeof keys>(key: K, value: PlayerPreferences[K]) {
  write(keys[key], String(value))
}

function historyKey(userId?: number | null) {
  // Legacy history has no reliable account owner. Leave it intact and unassigned.
  return userId === undefined ? 'recent_history' : `recent_history_${userId ?? 'guest'}`
}

export function loadRecentHistory(userId?: number | null): RecentPlayItem[] {
  try {
    const raw = read(historyKey(userId))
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

export function prependRecentSong(list: RecentPlayItem[], song: Song, userId?: number | null): RecentPlayItem[] {
  if (!song.id || song.id < 0) return list
  const entry: RecentPlayItem = { song, playTime: Date.now() }
  const next = [entry, ...list.filter((item) => item.song.id !== song.id)].slice(0, 150)
  write(historyKey(userId), JSON.stringify(next))
  return next
}

export function updateRecentSongMetadata(
  list: RecentPlayItem[],
  song: Song,
  userId?: number | null,
): RecentPlayItem[] {
  if (!song.id || song.id < 0) return list
  let changed = false
  const next = list.map((item) => {
    if (item.song.id !== song.id || getSongCover(item.song)) return item
    changed = true
    return { ...item, song }
  })
  if (!changed) return list
  write(historyKey(userId), JSON.stringify(next))
  return next
}

function compactSong(song: Song): Song {
  const album = song.al ?? song.album
  return {
    id: song.id,
    name: song.name,
    ar: (song.ar ?? song.artists)?.map(({ id, name }) => ({ id, name })),
    al: album && { id: album.id, name: album.name, picUrl: album.picUrl },
    dt: song.dt ?? song.duration,
    mv: song.mv ?? song.mvid,
  }
}

export function clearLastPosition(): void {
  try {
    localStorage.removeItem('netease_player_last_position')
  } catch {
    write('last_position', '')
  }
}

export function saveLastPosition(songId: number, timeSec: number): void {
  if (!Number.isFinite(songId) || songId <= 0 || !Number.isFinite(timeSec) || timeSec < 0) return
  write('last_position', JSON.stringify({ songId, timeSec: Math.round(timeSec * 10) / 10 }))
}

export function loadLastPosition(songId: number): number {
  if (!Number.isFinite(songId) || songId <= 0) return 0
  try {
    const raw = read('last_position')
    if (!raw) return 0
    const parsed = JSON.parse(raw) as { songId?: unknown; timeSec?: unknown }
    if (
      parsed?.songId === songId &&
      typeof parsed.timeSec === 'number' &&
      Number.isFinite(parsed.timeSec) &&
      parsed.timeSec > 0
    ) {
      return parsed.timeSec
    }
  } catch {
  }
  return 0
}

const NAV_TABS = ['library', 'new', 'featured', 'discoverPodcasts', 'fm', 'following'] as const
export type NavTab = (typeof NAV_TABS)[number]

export function isNavTab(view: ViewMode): view is NavTab {
  return (NAV_TABS as readonly string[]).includes(view)
}

export function saveLastNavTab(tab: NavTab): void {
  if (!isNavTab(tab)) return
  write('last_nav_tab', tab)
}

export function loadLastNavTab(): NavTab {
  const value = read('last_nav_tab')
  return value && (NAV_TABS as readonly string[]).includes(value) ? (value as NavTab) : 'new'
}

export function saveLastPlaying(playing: boolean): void {
  write('last_playing', playing ? 'true' : 'false')
}

export function loadLastPlaying(): boolean {
  return read('last_playing') === 'true'
}

export function clearLastSession(): void {
  clearLastPosition()
  try {
    localStorage.removeItem('netease_player_last_session')
    localStorage.removeItem('netease_player_last_playing')
  } catch {
    write('last_session', '')
    write('last_playing', 'false')
  }
}

export function saveLastSession(song: Song, queue: Song[], currentIndex = queue.indexOf(song)): void {
  if (song.id <= 0) return
  try {
    // Preserve the whole order, without storing large API responses for every item.
    const compact = queue.filter((item) => item.id > 0).map(compactSong)
    const current = compactSong(song)
    const index = queue[currentIndex]?.id === song.id
      ? queue.slice(0, currentIndex).filter((item) => item.id > 0).length
      : compact.findIndex((item) => item.id === song.id)
    const save = (items: Song[]) => write('last_session', JSON.stringify({
      song: current, queue: items, currentIndex: items.indexOf(compact[index]),
    }))
    if (save(compact)) return
    // Under storage pressure retain the current track and its neighbours.
    const sliceAround = (radius: number) => {
      const start = Math.max(0, Math.min(index - radius, compact.length - radius * 2))
      return compact.slice(start, start + radius * 2)
    }
    if (save(sliceAround(50))) return
    if (save(sliceAround(10))) return
    save([current])
  } catch {
    // A malformed response should not prevent the track from playing.
  }
}

export function loadLastSession(): { song: Song; queue: Song[]; currentIndex: number } | null {
  try {
    const raw = read('last_session')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { song?: Song; queue?: Song[]; currentIndex?: number }
    const song = parsed?.song
    if (song && song.id > 0) {
      const queue = Array.isArray(parsed.queue) ? parsed.queue.filter((item) => item?.id > 0) : []
      // Older versions stored only the first 100 tracks.
      if (!queue.some((item) => item.id === song.id)) queue.unshift(song)
      const index = parsed.currentIndex ?? -1
      const currentIndex = queue[index]?.id === song.id ? index : queue.findIndex((item) => item.id === song.id)
      return { song: queue[currentIndex], queue, currentIndex }
    }
  } catch {
  }
  return null
}
