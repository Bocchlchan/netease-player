import { getSongArtists, getSongDurationMs, type Song } from '../api/types'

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
