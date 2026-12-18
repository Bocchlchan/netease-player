import { getSongArtists, getSongDurationMs, type Song } from '../api/types'

export interface DuplicateSongGroup {
  key: string
  reason: 'id' | 'title'
  original: Song
  duplicates: Array<{ song: Song; index: number }>
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function findDuplicateSongs(songs: readonly Song[]): DuplicateSongGroup[] {
  const seenById = new Map<number, Song>()
  const seenByTitle = new Map<string, Song>()
  const groups = new Map<string, DuplicateSongGroup>()

  for (let i = 0; i < songs.length; i++) {
    const song = songs[i]
    const idOriginal = song.id ? seenById.get(song.id) : undefined
    if (idOriginal) {
      const key = `id:${song.id}`
      const existing = groups.get(key)
      if (existing) {
        existing.duplicates.push({ song, index: i })
      } else {
        groups.set(key, { key, reason: 'id', original: idOriginal, duplicates: [{ song, index: i }] })
      }
      continue
    }

    const titleKey = `${normalizeText(song.name)}::${normalizeText(getSongArtists(song))}`
    const titleOriginal = song.name.trim() ? seenByTitle.get(titleKey) : undefined
    if (titleOriginal) {
      const key = `title:${titleKey}`
      const existing = groups.get(key)
      if (existing) {
        existing.duplicates.push({ song, index: i })
      } else {
        groups.set(key, {
          key,
          reason: 'title',
          original: titleOriginal,
          duplicates: [{ song, index: i }],
        })
      }
      continue
    }

    if (song.id) seenById.set(song.id, song)
    if (song.name.trim()) seenByTitle.set(titleKey, song)
  }

  return [...groups.values()]
}

export type PlaylistExportFormat = 'txt' | 'json' | 'm3u'

export function formatPlaylistExport(
  playlistName: string,
  songs: readonly Song[],
  format: PlaylistExportFormat,
): string {
  if (format === 'json') {
    return JSON.stringify(
      {
        name: playlistName,
        exportedAt: new Date().toISOString(),
        count: songs.length,
        tracks: songs.map((song) => ({
          id: song.id,
          name: song.name,
          artists: getSongArtists(song),
          album: song.al?.name ?? song.album?.name ?? '',
          durationSec: Math.round(getSongDurationMs(song) / 1000),
          url: song.id > 0 ? `https://music.163.com/#/song?id=${song.id}` : '',
        })),
      },
      null,
      2,
    )
  }

  if (format === 'm3u') {
    const lines = ['#EXTM3U', `#PLAYLIST:${playlistName}`]
    for (const song of songs) {
      const dur = Math.max(0, Math.round(getSongDurationMs(song) / 1000))
      const artist = getSongArtists(song)
      lines.push(`#EXTINF:${dur},${artist} - ${song.name}`)
      lines.push(song.id > 0 ? `https://music.163.com/#/song?id=${song.id}` : song.name)
    }
    return lines.join('\n')
  }

  return [
    `${playlistName} (${songs.length} 首)`,
    '----------------------------------------',
    ...songs.map((song, idx) => {
      const album = song.al?.name ?? song.album?.name ?? ''
      const suffix = album ? ` — 《${album}》` : ''
      return `${idx + 1}. ${song.name} - ${getSongArtists(song)}${suffix}`
    }),
  ].join('\n')
}
