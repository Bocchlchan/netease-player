import { QUALITY_OPTIONS, type AudioQualityLevel, type RecentPlayItem, type Song } from '../../api/types'
import type { LyricScrapeSources, LyricScrapeNotifyMode } from '../../core/lyricScraper'
import type { ThemeMode } from './types'

// Keep the on-disk keys stable across versions.
const keys = {
  quality: 'quality_level',
  downloadQuality: 'download_quality_level',
  volume: 'volume',
  playbackRate: 'playback_rate',
  adaptiveThemeEnabled: 'adaptive_theme',
  themeMode: 'theme_mode',
  autoPlayLast: 'auto_play_last',
  showTranslation: 'show_translation',
  showRomaji: 'show_romaji',
  showSpectrum: 'show_spectrum',
  showLyricAudioBadge: 'show_lyric_audio_badge',
  showLyricMemoryBadge: 'show_lyric_memory_badge',
  automixEnabled: 'automix',
  mvMiniWindowEnabled: 'mv_mini_window',
  autoScrapeLyricEnabled: 'auto_scrape_lyric',
  lyricScrapeNotifyEnabled: 'lyric_scrape_notify',
  autoTranslateLyricEnabled: 'auto_translate_lyric',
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
  } catch {
    // Playback must still work when storage is unavailable or full.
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
    netease: sources.netease !== false,
    kugou: sources.kugou !== false,
    lrclib: sources.lrclib !== false,
  }
}

export function loadPreferences() {
  const volume = Number(read(keys.volume) ?? 0.8)
  const rate = Number(read(keys.playbackRate))
  const theme = read(keys.themeMode)
  const themeMode: ThemeMode = theme === 'light' || theme === 'dark' ? theme : 'system'
  const notify = read('lyric_scrape_notify_mode')
  const lyricScrapeNotifyMode: LyricScrapeNotifyMode =
    notify === 'app' || notify === 'system' ? notify : 'smart'
  return {
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.8,
    playbackRate: rate >= 0.5 && rate <= 2 ? rate : 1,
    quality: readQuality(keys.quality, 'exhigh'),
    downloadQuality: readQuality(keys.downloadQuality, 'lossless'),
    themeMode,
    adaptiveThemeEnabled: read(keys.adaptiveThemeEnabled) !== 'false',
    autoPlayLast: (read(keys.autoPlayLast) ?? read('auto_play_liked')) === 'true',
    showTranslation: read(keys.showTranslation) !== 'false',
    showRomaji: read(keys.showRomaji) === 'true',
    showSpectrum: read(keys.showSpectrum) !== 'false',
    showLyricAudioBadge: read(keys.showLyricAudioBadge) !== 'false',
    showLyricMemoryBadge: read(keys.showLyricMemoryBadge) !== 'false',
    automixEnabled: read(keys.automixEnabled) !== 'false',
    mvMiniWindowEnabled: read(keys.mvMiniWindowEnabled) !== 'false',
    autoScrapeLyricEnabled: read(keys.autoScrapeLyricEnabled) !== 'false',
    lyricScrapeNotifyEnabled: read(keys.lyricScrapeNotifyEnabled) !== 'false',
    autoTranslateLyricEnabled: read(keys.autoTranslateLyricEnabled) !== 'false',
    lyricScrapeNotifyMode,
    lyricScrapeSources: readLyricSources(),
  }
}

export type PlayerPreferences = ReturnType<typeof loadPreferences>

export function savePreference<K extends keyof typeof keys>(key: K, value: PlayerPreferences[K]) {
  write(keys[key], String(value))
}

export function loadRecentHistory(): RecentPlayItem[] {
  try {
    const raw = read('recent_history')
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

export function prependRecentSong(list: RecentPlayItem[], song: Song): RecentPlayItem[] {
  if (!song.id || song.id < 0) return list
  const entry: RecentPlayItem = { song, playTime: Date.now() }
  const next = [entry, ...list.filter((item) => item.song.id !== song.id)].slice(0, 150)
  write('recent_history', JSON.stringify(next))
  return next
}

export function saveLastSession(song: Song, queue: Song[]): void {
  try {
    write('last_session', JSON.stringify({ song, queue: queue.slice(0, 100) }))
  } catch {
    // A malformed response should not prevent the track from playing.
  }
}

export function loadLastSession(): { song: Song; queue: Song[] } | null {
  try {
    const raw = read('last_session')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { song?: Song; queue?: Song[] }
    if (parsed?.song?.id && parsed.song.id > 0) {
      return { song: parsed.song, queue: Array.isArray(parsed.queue) ? parsed.queue : [parsed.song] }
    }
  } catch {
  }
  return null
}
