import type { Album, Artist, PlaylistSummary, Song } from '../api/types'

export type LibrarySection = 'recent' | 'smart' | 'artists' | 'albums' | 'songs' | 'genres'
export type LibrarySongSort = 'default' | 'name' | 'artist' | 'album'

export interface LibraryArtistGroup {
  id: number
  name: string
  avatarUrl?: string
  songs: Song[]
  albums: Album[]
}

export interface LibraryAlbumEntry {
  id: number
  name: string
  picUrl?: string
  artistName: string
  publishTime?: number
  trackCount: number
  songs: Song[]
  isSubscribed: boolean
}

export interface LibraryGenreGroup {
  name: string
  playlists: PlaylistSummary[]
  songs: Song[]
}

function getSongArtistEntries(song: Song): Artist[] {
  const list = song.ar ?? song.artists ?? []
  return list.filter((a) => a && a.name)
}

function getSongPrimaryArtistName(song: Song): string {
  const list = getSongArtistEntries(song)
  return list.length > 0 ? list.map((a) => a.name).join(' / ') : '未知艺人'
}

function getSongAlbumEntry(song: Song): Album | undefined {
  return song.al ?? song.album
}

export function aggregateLibrarySongs(
  likedTracks: Song[],
  recentSongs: Song[],
  cloudSongs: Song[],
): Song[] {
  const seen = new Set<number>()
  const result: Song[] = []
  for (const group of [likedTracks, recentSongs, cloudSongs]) {
    for (const song of group) {
      if (!song || seen.has(song.id)) continue
      seen.add(song.id)
      result.push(song)
    }
  }
  return result
}

export function aggregateLibraryAlbums(
  subAlbums: Album[],
  songs: Song[],
): LibraryAlbumEntry[] {
  const map = new Map<number, LibraryAlbumEntry>()

  for (const album of subAlbums) {
    if (!album?.id || !album.name) continue
    map.set(album.id, {
      id: album.id,
      name: album.name,
      picUrl: album.picUrl,
      artistName:
        album.artist?.name ??
        album.artists?.map((a) => a.name).filter(Boolean).join(' / ') ??
        '未知艺人',
      publishTime: album.publishTime,
      trackCount: album.size ?? 0,
      songs: [],
      isSubscribed: true,
    })
  }

  for (const song of songs) {
    const al = getSongAlbumEntry(song)
    if (!al?.id || !al.name) continue
    const existing = map.get(al.id)
    if (existing) {
      existing.songs.push(song)
      if (!existing.picUrl && al.picUrl) existing.picUrl = al.picUrl
      if (existing.songs.length > existing.trackCount) {
        existing.trackCount = existing.songs.length
      }
      continue
    }
    map.set(al.id, {
      id: al.id,
      name: al.name,
      picUrl: al.picUrl,
      artistName: getSongPrimaryArtistName(song),
      publishTime: al.publishTime ?? song.publishTime,
      trackCount: 1,
      songs: [song],
      isSubscribed: false,
    })
  }

  return Array.from(map.values())
}

export function aggregateLibraryArtists(
  subArtists: Artist[],
  songs: Song[],
  albums: LibraryAlbumEntry[],
): LibraryArtistGroup[] {
  const map = new Map<number, LibraryArtistGroup>()

  for (const artist of subArtists) {
    if (!artist?.id || !artist.name) continue
    map.set(artist.id, {
      id: artist.id,
      name: artist.name,
      avatarUrl: artist.picUrl ?? artist.img1v1Url ?? artist.cover ?? artist.avatar,
      songs: [],
      albums: [],
    })
  }

  for (const song of songs) {
    const artists = getSongArtistEntries(song)
    const fallbackAlbumPic = getSongAlbumEntry(song)?.picUrl
    for (const artist of artists) {
      if (!artist.id) continue
      let group = map.get(artist.id)
      if (!group) {
        group = {
          id: artist.id,
          name: artist.name,
          avatarUrl: artist.picUrl ?? artist.img1v1Url ?? fallbackAlbumPic,
          songs: [],
          albums: [],
        }
        map.set(artist.id, group)
      } else if (!group.avatarUrl) {
        group.avatarUrl = artist.picUrl ?? artist.img1v1Url ?? fallbackAlbumPic
      }
      if (!group.songs.some((s) => s.id === song.id)) {
        group.songs.push(song)
      }
    }
  }

  for (const album of albums) {
    const sampleSong = album.songs[0]
    if (!sampleSong) continue
    for (const artist of getSongArtistEntries(sampleSong)) {
      const group = map.get(artist.id)
      if (!group) continue
      if (!group.albums.some((a) => a.id === album.id)) {
        group.albums.push({
          id: album.id,
          name: album.name,
          picUrl: album.picUrl,
          publishTime: album.publishTime,
          size: album.trackCount,
          artist: { id: group.id, name: group.name },
        })
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.songs.length !== a.songs.length) return b.songs.length - a.songs.length
    return a.name.localeCompare(b.name, 'zh-CN')
  })
}

export function aggregateLibraryGenres(
  playlists: PlaylistSummary[],
  likedTracks: Song[],
  cloudSongs: Song[],
): LibraryGenreGroup[] {
  const buckets = new Map<string, LibraryGenreGroup>()
  const ensure = (name: string): LibraryGenreGroup => {
    let bucket = buckets.get(name)
    if (!bucket) {
      bucket = { name, playlists: [], songs: [] }
      buckets.set(name, bucket)
    }
    return bucket
  }

  if (likedTracks.length > 0) {
    ensure('我喜欢的音乐').songs = likedTracks
  }
  if (cloudSongs.length > 0) {
    ensure('音乐云盘').songs = cloudSongs
  }

  for (const pl of playlists) {
    const tags = (pl.tags ?? []).map((t) => t.trim()).filter(Boolean)
    if (tags.length === 0) {
      ensure('未分类歌单').playlists.push(pl)
      continue
    }
    for (const tag of tags) {
      ensure(tag).playlists.push(pl)
    }
  }

  return Array.from(buckets.values()).sort((a, b) => {
    const scoreA = a.songs.length + a.playlists.length * 10
    const scoreB = b.songs.length + b.playlists.length * 10
    if (a.name === '我喜欢的音乐') return -1
    if (b.name === '我喜欢的音乐') return 1
    if (a.name === '未分类歌单') return 1
    if (b.name === '未分类歌单') return -1
    return scoreB - scoreA
  })
}

export function sortLibrarySongs(songs: Song[], sortBy: LibrarySongSort): Song[] {
  if (sortBy === 'default') return songs
  const copy = [...songs]
  copy.sort((a, b) => {
    if (sortBy === 'name') {
      return a.name.localeCompare(b.name, 'zh-CN')
    }
    if (sortBy === 'artist') {
      return getSongPrimaryArtistName(a).localeCompare(getSongPrimaryArtistName(b), 'zh-CN')
    }
    return (getSongAlbumEntry(a)?.name ?? '').localeCompare(getSongAlbumEntry(b)?.name ?? '', 'zh-CN')
  })
  return copy
}

export function matchesLibraryQuery(text: string | undefined, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return (text ?? '').toLowerCase().includes(q)
}
