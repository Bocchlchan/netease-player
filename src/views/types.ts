import type { ReactNode } from 'react'
import type {
  Album,
  Artist,
  ArtistExtraProfile,
  DjRadio,
  LyricSearchSong,
  MvItem,
  PlaylistSummary,
  SearchBestMatchResult,
  Song,
  UserDetailInfo,
  UserProfile,
} from '../api/netease'

export interface RenderSongListOptions {
  selectable?: boolean
  selectedIds?: Set<number>
  onToggleSelect?: (songId: number) => void
  onRemoveFromPlaylist?: (song: Song) => void
  onTrashFm?: (song: Song) => void
  onDeleteCloud?: (song: Song) => void
  onMatchCloud?: (song: Song) => void
  timeColumnLabel?: string
  showFullDate?: boolean
}

export type RenderSongListFn = (
  songs: Song[],
  fallbackCover?: string,
  playTimeBySongId?: Record<number, number>,
  options?: RenderSongListOptions,
) => ReactNode

export type FeaturedTab = 'toplists' | 'square' | 'artists' | 'newAlbums' | 'newSongs' | 'mvs'
export type RecordTab = 'recent' | 1 | 0 | 'report'
export type SearchTab = 1 | 10 | 100 | 1000 | 1004 | 1006 | 1009 | 1002

export interface SearchResultsState {
  songs: Song[]
  lyricSongs: LyricSearchSong[]
  albums: Album[]
  artists: Artist[]
  playlists: PlaylistSummary[]
  mvs: MvItem[]
  djRadios: DjRadio[]
  users: UserProfile[]
  bestMatch?: SearchBestMatchResult
  errorCode?: number
  errorMessage?: string
}

export interface ActiveAlbumState {
  album: Album | null
  songs: Song[]
  isSub?: boolean
  subCount?: number
}

export interface ActiveArtistState {
  artist: Artist | null
  hotSongs: Song[]
  albums: Album[]
  mvs: MvItem[]
  similar: Artist[]
  profile: ArtistExtraProfile | null
}

export interface ActivePodcastState {
  radio: DjRadio
  episodes: Song[]
}

export interface OtherUserProfileState {
  user: UserProfile
  detail: UserDetailInfo | null
  playlists: PlaylistSummary[]
  recentSongs: Song[]
  canSeeFansOrFollows?: boolean
  fansOrFollowsPrivacyMessage?: string
}
