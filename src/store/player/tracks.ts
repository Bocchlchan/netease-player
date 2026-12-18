import {
  getSongUrl, getLyric, getSongAvailableQualities, QUALITY_OPTIONS,
  type AudioQualityLevel, type Song,
} from '../../api/netease'
import { parseLrcWithTranslation } from '../../core/lyricParser'
import type { PreparedSongPayload } from './types'

export async function resolveSongPayload(song: Song, quality: AudioQualityLevel) {
  const [stream, lyricData, available] = await Promise.all([
    getSongUrl(song.id, quality),
    getLyric(song.id).catch(() => null),
    getSongAvailableQualities(song.id).catch(() => [] as AudioQualityLevel[]),
  ])
  const lyrics = lyricData
    ? parseLrcWithTranslation(lyricData.lrc, lyricData.tlyric, lyricData.romalrc, lyricData.yrc)
    : []
  const actual = QUALITY_OPTIONS.find((q) => q.value === stream.level)?.value
  const availableQualities = actual && !available.includes(actual) ? [...available, actual] : available
  return { song, ...stream, lyrics, pureMusic: Boolean(lyricData?.pureMusic), availableQualities }
}

export function streamState({ url, level, br, type, size, sr }: PreparedSongPayload) {
  return {
    audioUrl: url,
    actualLevel: level,
    audioInfo: { br, type, size, sr },
    isLoadingUrl: false,
  }
}
