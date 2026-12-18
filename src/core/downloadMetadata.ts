import { getLyric, getSongsByIds } from '../api/catalog'
import {
  getSongArtistList,
  getSongArtists,
  getSongCover,
  type DownloadMetadata,
  type Song,
} from '../api/types'
import { parseLrcWithTranslation } from './lyricParser'

// Optional lookups run concurrently. Keep the successful one if the other stalls.
async function optional<T>(request: Promise<T>): Promise<T | undefined> {
  let timer: number | undefined
  try {
    return await Promise.race([
      request,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(() => resolve(undefined), 4000)
      }),
    ])
  } catch {
    return undefined
  } finally {
    window.clearTimeout(timer)
  }
}

function positive(value?: number) {
  return value && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function originalCover(song: Song) {
  // The UI normally requests WebP thumbnails. Embedded artwork needs the original.
  const url = URL.parse(getSongCover(song, ''), 'https://music.163.com/')
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.endsWith('.126.net')
    || url.port || url.username || url.password || !/\.(?:jpe?g|png)$/i.test(url.pathname)) {
    return undefined
  }
  return `https://${url.hostname}${url.pathname}`
}

function releaseDate(song: Song) {
  const time = song.publishTime || song.al?.publishTime || song.album?.publishTime
  if (!time || !Number.isSafeInteger(time)) return undefined
  // NetEase represents a release day as midnight in China, often 16:00 UTC the day before.
  const date = new Date(time + 8 * 3600_000)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : undefined
}

async function downloadLyrics(songId: number) {
  const { pureMusic, lrc, yrc } = await getLyric(songId)
  if (pureMusic) return undefined
  if (lrc.trim()) return lrc.trim()
  // Some tracks only provide word-timed YRC. Save ordinary time-tagged LRC for other players.
  return parseLrcWithTranslation('', '', '', yrc).map(({ time, text }) => {
    const ms = Math.round(time * 1000)
    const minutes = String(Math.floor(ms / 60000)).padStart(2, '0')
    const seconds = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0')
    return `[${minutes}:${seconds}]${text}`
  }).join('\n') || undefined
}

export async function buildDownloadMetadata(song: Song): Promise<DownloadMetadata> {
  const songId = positive(song.neteaseId) ?? song.id
  const album = song.al ?? song.album
  const coverUrl = originalCover(song)
  const date = releaseDate(song)
  const track = positive(song.no)
  const durationMs = positive(song.dt) ?? positive(song.duration)
  const complete = song.name && getSongArtistList(song).length && album?.name &&
    coverUrl && date && track && durationMs

  const [detail, lyrics] = await Promise.all([
    complete ? undefined : optional(getSongsByIds([songId]).then((songs) => songs.find((s) => s.id === songId))),
    optional(downloadLyrics(songId)),
  ])
  const source = detail ?? song
  const artists = getSongArtistList(source).length ? source : song
  const fullAlbum = source.al ?? source.album
  return {
    songId,
    title: source.name || song.name,
    artist: getSongArtists(artists),
    artistId: positive(getSongArtistList(artists)[0]?.id),
    album: fullAlbum?.name || album?.name,
    albumId: positive(fullAlbum?.id) ?? positive(album?.id),
    coverUrl: originalCover(source) ?? coverUrl,
    date: releaseDate(source) ?? date,
    track: positive(source.no) ?? track,
    durationMs: positive(source.dt) ?? positive(source.duration) ?? durationMs,
    lyrics,
  }
}
