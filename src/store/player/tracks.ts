import {
  getSongUrl, getLyric, getSongAvailableQualities, QUALITY_OPTIONS,
  type AudioQualityLevel, type Song,
} from '../../api/netease'
import { parseLrcWithTranslation } from '../../core/lyricParser'
import type { PreparedSongPayload } from './types'

export async function resolveSongPayload(song: Song, quality: AudioQualityLevel) {
  const stream = getSongUrl(song.id, quality)
  const lyricData = getLyric(song.id).then((data) => ({
    lyrics: parseLrcWithTranslation(data.lrc, data.tlyric, data.romalrc, data.yrc),
    pureMusic: Boolean(data.pureMusic),
  })).catch(() => ({ lyrics: [], pureMusic: false }))
  const qualities = getSongAvailableQualities(song.id).catch(() => [] as AudioQualityLevel[])
  return { song, ...await stream, lyricData, qualities }
}

export function availableLevels(available: AudioQualityLevel[], level: string | null) {
  const actual = QUALITY_OPTIONS.find((q) => q.value === level)?.value
  return actual && !available.includes(actual) ? [...available, actual] : available
}

export function streamState({ url, level, br, type, size, sr }: PreparedSongPayload) {
  return {
    audioUrl: url,
    actualLevel: level,
    audioInfo: { br, type, size, sr },
    isLoadingUrl: false,
  }
}
