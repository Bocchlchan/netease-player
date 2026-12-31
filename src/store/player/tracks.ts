import {
  getSongArtists, getSongCover, getSongDurationMs, getSongUrl, getLyric,
  getSongAvailableQualities, getSongsByIds, QUALITY_OPTIONS,
  type AudioQualityLevel, type Song,
} from '../../api/netease'
import { parseLrcWithTranslation } from '../../core/lyricParser'
import type { PreparedSongPayload } from './types'

let unblockEnabled = true

export function setUnblockEnabled(enabled: boolean): void {
  unblockEnabled = enabled
}

export async function resolveSongUrlWithUnblock(song: Song, quality: AudioQualityLevel) {
  const official = await getSongUrl(song.id, quality)
  if ((official.url && !official.isPreview) || !unblockEnabled || song.id <= 0) {
    return official
  }
  const unblock = typeof window !== 'undefined' ? window.electronAPI?.unblockResolve : undefined
  if (!unblock) return official
  try {
    const artistText = getSongArtists(song)
    const artists =
      artistText && artistText !== '未知歌手'
        ? artistText.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean)
        : []
    const found = await unblock({
      id: song.id,
      name: song.name,
      artists,
      durationMs: getSongDurationMs(song),
      level: quality,
    })
    if (found?.url) {
      return {
        url: found.url,
        level: found.level,
        br: found.br,
        type: found.type,
        size: 0,
        sr: 0,
        isPreview: false,
        source: found.source,
      }
    }
  } catch {
  }
  return official
}

function mergeSongMetadata(base: Song, full: Song): Song {
  const baseAl = base.al ?? base.album
  const fullAl = full.al ?? full.album
  const mergedAl = fullAl
    ? {
        ...(baseAl ?? { id: 0, name: '' }),
        ...fullAl,
        id: fullAl.id || baseAl?.id || 0,
        name: fullAl.name || baseAl?.name || '',
        picUrl: fullAl.picUrl || baseAl?.picUrl || undefined,
      }
    : baseAl
  const hasBaseArtists = Boolean(base.ar?.length || base.artists?.length)
  const fullArtists = full.ar?.length ? full.ar : full.artists?.length ? full.artists : undefined
  const shouldFillArtists = !hasBaseArtists && Boolean(fullArtists)
  const shouldFillDuration = (base.dt ?? base.duration ?? 0) <= 0 && (full.dt ?? full.duration ?? 0) > 0
  const shouldFillMv = base.mv == null && base.mvid == null && (full.mv ?? full.mvid) != null
  const gainedCover = Boolean(mergedAl?.picUrl && !getSongCover(base))
  if (!gainedCover && !shouldFillArtists && !shouldFillDuration && !shouldFillMv) {
    return base
  }
  return {
    ...base,
    ...(mergedAl ? { al: mergedAl, ...(base.album ? { album: mergedAl } : {}) } : {}),
    ...(shouldFillArtists ? { ar: fullArtists } : {}),
    ...(shouldFillDuration ? { dt: full.dt ?? full.duration } : {}),
    ...(shouldFillMv ? { mv: full.mv ?? full.mvid } : {}),
  }
}

export async function hydrateSongMetadata(song: Song): Promise<Song | null> {
  if (!song.id || song.id <= 0 || getSongCover(song)) return null
  try {
    const details = await getSongsByIds([song.id])
    const match = details.find((item) => item.id === song.id)
    if (!match) return null
    const merged = mergeSongMetadata(song, match)
    return merged === song ? null : merged
  } catch {
    return null
  }
}

export async function resolveSongPayload(
  song: Song,
  quality: AudioQualityLevel,
): Promise<Omit<PreparedSongPayload, 'url'> & { url: string | null }> {
  const stream = resolveSongUrlWithUnblock(song, quality)
  const lyricData = getLyric(song.id).then((data) => ({
    lyrics: parseLrcWithTranslation(data.lrc, data.tlyric, data.romalrc, data.yrc),
    pureMusic: Boolean(data.pureMusic),
  })).catch(() => ({ lyrics: [], pureMusic: false }))
  const qualities = getSongAvailableQualities(song.id).catch(() => [] as AudioQualityLevel[])
  const { url, level, br, type, size, sr, isPreview, source } = (await stream) as {
    url: string | null
    level: string
    br: number
    type: string
    size: number
    sr: number
    isPreview: boolean
    source?: string
  }
  return { song, url, level, br, type, size, sr, isPreview, source, lyricData, qualities }
}

export function availableLevels(available: AudioQualityLevel[], level: string | null) {
  const actual = QUALITY_OPTIONS.find((q) => q.value === level)?.value
  return actual && !available.includes(actual) ? [...available, actual] : available
}

export function streamState({ url, level, br, type, size, sr, isPreview, source }: PreparedSongPayload) {
  return {
    audioUrl: url,
    actualLevel: level,
    audioInfo: { br, type, size, sr, isPreview, ...(source ? { source } : {}) },
    isLoadingUrl: false,
  }
}
