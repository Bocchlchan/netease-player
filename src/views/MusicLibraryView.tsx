import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Disc3,
  Heart,
  LayoutGrid,
  ListFilter,
  ListMusic,
  Mic2,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  X,
} from '../icons'
import {
  getCloudLibrary,
  getPlaylistDetail,
  getSongArtists,
  getSubAlbums,
  getSubArtists,
  normalizeImgUrl,
  type Album,
  type Artist,
  type PlaylistDetail,
  type PlaylistSummary,
  type Song,
  type UserProfile,
} from '../api/netease'
import {
  aggregateLibraryAlbums,
  aggregateLibraryArtists,
  aggregateLibraryGenres,
  aggregateLibrarySongs,
  matchesLibraryQuery,
  sortLibrarySongs,
  type LibrarySection,
  type LibrarySongSort,
} from '../core/libraryData'
import type { CommentTarget } from '../components/CommentDrawer'
import { CustomSelect } from '../components/CustomSelect'
import { AlbumGrid, PlaylistGrid } from '../components/MediaGrids'
import { PlaylistSkeleton, SongListSkeleton } from '../components/LoadingSkeleton'
import { PlaylistSpiralStack } from '../components/PlaylistSpiralStack'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import type { ViewMode } from '../types/view'
import { playShuffled } from '../store/playerStore'
import { PlaylistDetailView } from './PlaylistDetailView'
import { SmartPlaylists } from './SmartPlaylists'
import type { RenderSongListFn } from './types'

interface MusicLibraryViewProps {
  user: UserProfile | null
  userPlaylists: PlaylistSummary[]
  onRetryPlaylists?: () => void
  likedPlaylist?: PlaylistSummary
  activePlaylist: PlaylistDetail | null
  recentSongs: Song[]
  recentPlayTimeMap: Record<number, number>
  onRefreshRecent?: () => void
  likedIds: ReadonlySet<number>
  subAlbums: Album[]
  subArtists: Artist[]
  localFilesCount: number
  isHeartbeatMode: boolean
  startingHeartbeat: boolean
  onRequireLogin: () => void
  onNavigate: (view: ViewMode) => void
  onSelectPlaylist: (id: number) => Promise<PlaylistDetail | null>
  onApplyPlaylist: (pl: PlaylistDetail) => void
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
  onPlaySongs: (song: Song, queue: Song[]) => void
  onStartHeartbeat: () => void
  onToggleSubscribePlaylist: (pl: PlaylistDetail) => void
  onCreatePlaylist: () => void
  onEditPlaylist: () => void
  onDeletePlaylist: (pl: PlaylistDetail) => void
  onRemoveSongsFromPlaylist: (playlistId: number, songs: Song[]) => void
  onAddSongsToPlaylist: (songs: Song[]) => void
  onDownloadAll: (songs: Song[]) => void
  onShare: (target: ShareTarget) => void
  onOpenComments: (target: CommentTarget) => void
  renderSongList: RenderSongListFn
}

const LIBRARY_NAV: Array<{ id: LibrarySection; label: string; icon: React.ReactNode }> = [
  { id: 'recent', label: '最近播放', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
  { id: 'smart', label: '智能歌单', icon: <ListFilter className="w-3.5 h-3.5" /> },
  { id: 'artists', label: '艺人', icon: <Mic2 className="w-3.5 h-3.5" /> },
  { id: 'albums', label: '专辑', icon: <Disc3 className="w-3.5 h-3.5" /> },
  { id: 'songs', label: '歌曲', icon: <Music className="w-3.5 h-3.5" /> },
  { id: 'genres', label: '类型', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
]

function MiniLibraryMockup() {
  return (
    <div
      aria-hidden="true"
      className="hidden lg:flex w-[360px] xl:w-[420px] shrink-0 am-shell bg-[var(--am-bg-modal)] overflow-hidden flex-col select-none translate-x-6"
    >
      <div className="h-7 px-3 border-b border-[var(--am-border-subtle)] bg-[var(--am-bg-topbar)] flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[var(--am-accent)]/80" />
          <span className="w-2 h-2 rounded-full bg-[var(--am-text-faint)]/40" />
          <span className="w-2 h-2 rounded-full bg-[var(--am-text-faint)]/40" />
        </div>
        <div className="w-20 h-3 rounded-none bg-[var(--am-bg-surface)]" />
        <div className="w-8 h-3 rounded-none bg-[var(--am-bg-surface)]" />
      </div>
      <div className="flex h-[250px]">
        <div className="w-[104px] border-r border-[var(--am-border-subtle)] bg-[var(--am-bg-subbar)] p-2.5 space-y-1.5">
          <div className="text-[9px] font-semibold text-[var(--am-text-faint)] px-1 pb-0.5">资料库</div>
          {LIBRARY_NAV.map(({ label, id }) => (
            <div
              key={label}
              className={`h-5 px-2 rounded-none text-[10px] flex items-center ${
                id === 'albums'
                  ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-medium'
                  : 'text-[var(--am-text-muted)]'
              }`}
            >
              {label}
            </div>
          ))}
          <div className="pt-2 text-[9px] font-semibold text-[var(--am-text-faint)] px-1">播放列表</div>
          <div className="h-2.5 w-4/5 mx-1 rounded-none bg-[var(--am-bg-surface)]" />
          <div className="h-2.5 w-3/5 mx-1 rounded-none bg-[var(--am-bg-surface)]" />
          <div className="h-2.5 w-2/3 mx-1 rounded-none bg-[var(--am-bg-surface)]" />
        </div>
        <div className="flex-1 p-3.5 grid grid-cols-3 gap-2.5 content-start bg-[var(--am-bg-main)]">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="space-y-1.5">
              <div
                className="aspect-square rounded-[4px]"
                style={{
                  background:
                    i % 3 === 0
                      ? 'linear-gradient(135deg, rgba(var(--am-accent-rgb), 0.32), rgba(var(--am-accent-rgb), 0.08))'
                      : i % 3 === 1
                        ? 'linear-gradient(135deg, var(--am-bg-surface-hover), var(--am-bg-surface))'
                        : 'linear-gradient(135deg, rgba(var(--am-ambient-rgb), 0.2), var(--am-bg-card))',
                }}
              />
              <div className="h-1.5 w-4/5 rounded-none bg-[var(--am-bg-surface-hover)]" />
              <div className="h-1.5 w-1/2 rounded-none bg-[var(--am-bg-surface)]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function SearchField({
  value,
  placeholder,
  onChange,
  className = 'w-48 sm:w-56',
}: {
  value: string
  placeholder: string
  onChange: (next: string) => void
  className?: string
}) {
  return (
    <div className={`relative min-w-0 max-w-full ${className}`}>
      <Search className="w-3.5 h-3.5 text-[var(--am-text-faint)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-8 pl-8 pr-7 rounded-none bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] outline-none text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)] cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  )
}

export function MusicLibraryView({
  user,
  userPlaylists,
  onRetryPlaylists,
  likedPlaylist,
  activePlaylist,
  recentSongs,
  recentPlayTimeMap,
  onRefreshRecent,
  likedIds,
  subAlbums: propSubAlbums,
  subArtists: propSubArtists,
  localFilesCount,
  isHeartbeatMode,
  startingHeartbeat,
  onRequireLogin,
  onNavigate,
  onSelectPlaylist,
  onApplyPlaylist,
  onOpenAlbum,
  onOpenArtist,
  onPlaySongs,
  onStartHeartbeat,
  onToggleSubscribePlaylist,
  onCreatePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  onRemoveSongsFromPlaylist,
  onAddSongsToPlaylist,
  onDownloadAll,
  onShare,
  onOpenComments,
  renderSongList,
}: MusicLibraryViewProps) {
  const [section, setSection] = useState<LibrarySection>('recent')
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(null)
  const [loadingPlaylist, setLoadingPlaylist] = useState(false)
  const [playlistError, setPlaylistError] = useState<string | null>(null)
  const [playlistCache, setPlaylistCache] = useState<{
    userId: number | null
    items: Record<number, PlaylistDetail>
  }>({ userId: null, items: {} })
  const [playlistsExpanded, setPlaylistsExpanded] = useState(true)

  const [librarySnapshot, setLibrarySnapshot] = useState<{
    userId: number | null
    likedTracks: Song[]
    albums: Album[]
    artists: Artist[]
    cloudSongs: Song[]
  }>({ userId: null, likedTracks: [], albums: [], artists: [], cloudSongs: [] })
  const [loadingLibrary, setLoadingLibrary] = useState(false)
  const loadedUserRef = useRef<number | null>(null)
  const loadedLikedId = useRef<number | undefined>(undefined)
  const playlistReqRef = useRef(0)

  const [query, setQuery] = useState('')
  const [songSort, setSongSort] = useState<LibrarySongSort>('default')
  const [selectedArtistId, setSelectedArtistId] = useState<number | null>(null)
  const [selectedGenreName, setSelectedGenreName] = useState<string | null>(null)
  const [showAllRecent, setShowAllRecent] = useState(false)

  const loadLibraryData = useCallback(
    async (force = false) => {
      if (!user) return
      if (!force && loadedUserRef.current === user.userId && loadedLikedId.current === likedPlaylist?.id) return
      loadedLikedId.current = likedPlaylist?.id
      const targetUserId = user.userId
      loadedUserRef.current = targetUserId
      setLoadingLibrary(true)
      try {
        const [likedRes, albumsRes, artistsRes, cloudRes] = await Promise.all([
          likedPlaylist
            ? getPlaylistDetail(likedPlaylist.id).catch(() => null)
            : Promise.resolve(null),
          getSubAlbums().catch(() => [] as Album[]),
          getSubArtists().catch(() => [] as Artist[]),
          getCloudLibrary().catch(() => null),
        ])
        if (loadedUserRef.current !== targetUserId || loadedLikedId.current !== likedPlaylist?.id) return
        setLibrarySnapshot({
          userId: targetUserId,
          likedTracks: likedRes?.tracks ?? [],
          albums: albumsRes,
          artists: artistsRes,
          cloudSongs: cloudRes?.songs ?? [],
        })
        if (likedRes) {
          setPlaylistCache((prev) => ({
            userId: targetUserId,
            items:
              prev.userId === targetUserId
                ? { ...prev.items, [likedRes.id]: likedRes }
                : { [likedRes.id]: likedRes },
          }))
        }
      } finally {
        if (loadedUserRef.current === targetUserId) {
          setLoadingLibrary(false)
        }
      }
    },
    [user, likedPlaylist],
  )

  useEffect(() => {
    if (!user) {
      loadedUserRef.current = null
      return
    }
    void loadLibraryData(false)
  }, [user, loadLibraryData])

  const activeSnapshot = user && librarySnapshot.userId === user.userId ? librarySnapshot : null
  const likedTracks = useMemo(() => activeSnapshot?.likedTracks ?? [], [activeSnapshot])
  const fetchedAlbums = useMemo(() => activeSnapshot?.albums ?? [], [activeSnapshot])
  const fetchedArtists = useMemo(() => activeSnapshot?.artists ?? [], [activeSnapshot])
  const cloudSongs = useMemo(() => activeSnapshot?.cloudSongs ?? [], [activeSnapshot])

  useEffect(() => () => { playlistReqRef.current++ }, [user?.userId])

  const openLibraryPlaylist = async (id: number, force = false) => {
    const req = ++playlistReqRef.current
    setSelectedPlaylistId(id)
    setPlaylistError(null)
    if (!force && user) {
      const cached =
        activePlaylist?.id === id
          ? activePlaylist
          : playlistCache.userId === user.userId
            ? playlistCache.items[id]
            : undefined
      if (cached) {
        setLoadingPlaylist(false)
        onApplyPlaylist(cached)
        return
      }
    }
    setLoadingPlaylist(true)
    try {
      const detail = await onSelectPlaylist(id)
      if (req !== playlistReqRef.current) return
      if (!detail) {
        setPlaylistError('未获取到歌单内容，请重试')
        return
      }
      if (user) {
        const targetUserId = user.userId
        setPlaylistCache((prev) => ({
          userId: targetUserId,
          items:
            prev.userId === targetUserId
              ? { ...prev.items, [detail.id]: detail }
              : { [detail.id]: detail },
        }))
      }
      onApplyPlaylist(detail)
    } catch (err) {
      if (req !== playlistReqRef.current) return
      setPlaylistError(err instanceof Error ? err.message : '歌单加载失败，请重试')
    } finally {
      if (req === playlistReqRef.current) {
        setLoadingPlaylist(false)
      }
    }
  }

  const displayedPlaylist =
    user && selectedPlaylistId !== null
      ? activePlaylist?.id === selectedPlaylistId
        ? activePlaylist
        : playlistCache.userId === user.userId
          ? playlistCache.items[selectedPlaylistId] ?? null
          : null
      : null

  const allSubAlbums = fetchedAlbums.length > 0 ? fetchedAlbums : propSubAlbums
  const allSubArtists = fetchedArtists.length > 0 ? fetchedArtists : propSubArtists

  const librarySongs = useMemo(
    () => aggregateLibrarySongs(likedTracks, recentSongs, cloudSongs),
    [likedTracks, recentSongs, cloudSongs],
  )

  const recentAlbums = useMemo(
    () => aggregateLibraryAlbums([], recentSongs),
    [recentSongs],
  )

  const libraryAlbums = useMemo(
    () => aggregateLibraryAlbums(allSubAlbums, librarySongs),
    [allSubAlbums, librarySongs],
  )

  const libraryArtists = useMemo(
    () => aggregateLibraryArtists(allSubArtists, librarySongs, libraryAlbums),
    [allSubArtists, librarySongs, libraryAlbums],
  )

  const libraryGenres = useMemo(
    () => aggregateLibraryGenres(userPlaylists, likedTracks, cloudSongs),
    [userPlaylists, likedTracks, cloudSongs],
  )

  const filteredSongs = useMemo(() => {
    const filtered = librarySongs.filter((s) => {
      if (!query.trim()) return true
      return (
        matchesLibraryQuery(s.name, query) ||
        matchesLibraryQuery(getSongArtists(s), query) ||
        matchesLibraryQuery(s.al?.name ?? s.album?.name, query)
      )
    })
    return sortLibrarySongs(filtered, songSort)
  }, [librarySongs, query, songSort])

  const filteredAlbums = useMemo(
    () =>
      libraryAlbums.filter(
        (a) => matchesLibraryQuery(a.name, query) || matchesLibraryQuery(a.artistName, query),
      ),
    [libraryAlbums, query],
  )

  const filteredArtists = useMemo(
    () => libraryArtists.filter((a) => matchesLibraryQuery(a.name, query)),
    [libraryArtists, query],
  )

  const activeArtist =
    filteredArtists.find((a) => a.id === selectedArtistId) ?? filteredArtists[0] ?? null
  const activeGenre =
    libraryGenres.find((g) => g.name === selectedGenreName) ?? libraryGenres[0] ?? null

  const ownedPlaylists = useMemo(
    () =>
      userPlaylists.filter(
        (pl) => pl.id !== likedPlaylist?.id && (!user || pl.creator?.userId === user.userId),
      ),
    [userPlaylists, likedPlaylist?.id, user],
  )
  const subscribedPlaylists = useMemo(
    () =>
      userPlaylists.filter(
        (pl) => pl.id !== likedPlaylist?.id && user && pl.creator?.userId !== user.userId,
      ),
    [userPlaylists, likedPlaylist?.id, user],
  )

  const handleSelectSection = (next: LibrarySection) => {
    playlistReqRef.current += 1
    setSelectedPlaylistId(null)
    setPlaylistError(null)
    setLoadingPlaylist(false)
    setQuery('')
    setSection(next)
    if (next === 'recent') onRefreshRecent?.()
  }

  return (
    <div className="am-library flex h-full overflow-hidden">
      <aside className="w-[clamp(124px,21cqw,208px)] shrink-0 border-r border-[var(--am-border-subtle)] bg-[var(--am-bg-subbar)]/75 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto py-3 space-y-4 am-fade-y-tight">
          <div>
            <div className="px-3.5 pb-1.5 text-[11px] font-semibold tracking-wide text-[var(--am-text-muted)]">
              资料库
            </div>
            {LIBRARY_NAV.map((item) => {
              const active = selectedPlaylistId === null && section === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectSection(item.id)}
                  className={`w-full h-7 px-3 rounded-none border-l-2 text-[12.5px] inline-flex items-center gap-2 transition cursor-pointer ${
                    active
                      ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.12)] text-[var(--am-accent)] font-semibold'
                      : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                  }`}
                >
                  <span className={active ? 'opacity-100' : 'text-[var(--am-text-muted)]'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>

          <div>
            <div className="px-3.5 pb-1.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPlaylistsExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer"
              >
                {playlistsExpanded ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <span>播放列表</span>
              </button>
              {user && (
                <button
                  type="button"
                  title="新建歌单"
                  onClick={onCreatePlaylist}
                  className="w-4 h-4 rounded-none inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              )}
            </div>
            {onRetryPlaylists && (
              <button type="button" onClick={onRetryPlaylists}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs text-[var(--am-accent)] cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> 重新加载歌单
              </button>
            )}
            {playlistsExpanded && (
              <>
                {likedPlaylist && (
                  <button
                    type="button"
                    onClick={() => void openLibraryPlaylist(likedPlaylist.id)}
                    className={`w-full h-7 px-3 rounded-none border-l-2 text-[12px] inline-flex items-center gap-2 transition cursor-pointer ${
                      selectedPlaylistId === likedPlaylist.id
                        ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.12)] text-[var(--am-accent)] font-semibold'
                        : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 shrink-0 ${
                        selectedPlaylistId === likedPlaylist.id
                          ? 'fill-current'
                          : 'text-[var(--am-accent)]'
                      }`}
                    />
                    <span className="truncate">{likedPlaylist.name}</span>
                  </button>
                )}
                {ownedPlaylists.map((pl) => {
                  const active = selectedPlaylistId === pl.id
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void openLibraryPlaylist(pl.id)}
                      className={`w-full h-7 px-3 rounded-none border-l-2 text-[12px] inline-flex items-center gap-2 transition cursor-pointer ${
                        active
                          ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.12)] text-[var(--am-accent)] font-semibold'
                          : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                      }`}
                    >
                      <ListMusic
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'opacity-100' : 'text-[var(--am-text-muted)]'
                        }`}
                      />
                      <span className="truncate">{pl.name}</span>
                    </button>
                  )
                })}
                {subscribedPlaylists.length > 0 && (
                  <div className="pt-2">
                    <div className="px-3.5 pb-1 text-[10px] font-medium text-[var(--am-text-faint)]">
                      收藏歌单
                    </div>
                    {subscribedPlaylists.map((pl) => {
                      const active = selectedPlaylistId === pl.id
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => void openLibraryPlaylist(pl.id)}
                          className={`w-full h-7 px-3 rounded-none border-l-2 text-[12px] inline-flex items-center gap-2 transition cursor-pointer ${
                            active
                              ? 'border-l-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.12)] text-[var(--am-accent)] font-semibold'
                              : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                          }`}
                        >
                          <ListMusic
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'opacity-100' : 'text-[var(--am-text-muted)]'
                            }`}
                          />
                          <span className="truncate">{pl.name}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
                {!user && (
                  <p className="px-3.5 py-1 text-[11px] text-[var(--am-text-faint)]">
                    登录后显示歌单
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </aside>

      <section className="am-library-content flex-1 min-w-0 h-full overflow-hidden">
        {user && selectedPlaylistId !== null ? (
          <div className="h-full overflow-y-auto px-7 lg:px-10 py-7 am-fade-y">
            {loadingPlaylist && !displayedPlaylist ? (
              <PlaylistSkeleton />
            ) : displayedPlaylist ? (
              <div key={displayedPlaylist.id} className="am-view-enter">
                <PlaylistDetailView
                  activePlaylist={displayedPlaylist}
                  isLikedPlaylist={displayedPlaylist.id === likedPlaylist?.id}
                  isOwnedPlaylist={Boolean(user && displayedPlaylist.creator?.userId === user.userId)}
                  isHeartbeatMode={isHeartbeatMode}
                  startingHeartbeat={startingHeartbeat}
                  onPlaySongs={onPlaySongs}
                  onStartHeartbeat={onStartHeartbeat}
                  onToggleSubscribePlaylist={onToggleSubscribePlaylist}
                  onEditPlaylist={onEditPlaylist}
                  onDeletePlaylist={onDeletePlaylist}
                  onRemoveSongsFromPlaylist={onRemoveSongsFromPlaylist}
                  onAddSongsToPlaylist={onAddSongsToPlaylist}
                  onDownloadAll={onDownloadAll}
                  onShare={onShare}
                  onOpenComments={onOpenComments}
                  renderSongList={renderSongList}
                />
              </div>
            ) : (
              <div className="py-24 flex flex-col items-center justify-center gap-3 text-center">
                <p className="text-xs text-[var(--am-text-muted)]">
                  {playlistError ?? '歌单加载失败'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPlaylistId !== null) {
                      void openLibraryPlaylist(selectedPlaylistId, true)
                    }
                  }}
                  className="h-8 px-4 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>重新加载</span>
                </button>
              </div>
            )}
          </div>
        ) : !user ? (
          <div className="h-full overflow-y-auto px-10 lg:px-16 py-10 flex items-center-safe justify-between gap-10">
            <div className="max-w-md space-y-4">
              <h1 className="text-[32px] font-bold tracking-tight text-[var(--am-text-primary)]">
                音乐
              </h1>
              <p className="text-[13.5px] leading-relaxed text-[var(--am-text-muted)]">
                添加到你账户的歌曲、专辑和歌单会集中显示在音乐资料库中。登录网易云账号后即可同步你的收藏和云盘。
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('featured')}
                  className="h-9 px-4 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[13px] font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
                >
                  前往浏览
                </button>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="h-9 px-4 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-medium text-[var(--am-accent-fg)] am-press cursor-pointer"
                >
                  登录网易云音乐
                </button>
              </div>
              {localFilesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('local')}
                  className="text-xs text-[var(--am-accent)] hover:underline cursor-pointer"
                >
                  查看本地音乐（{localFilesCount} 首）
                </button>
              )}
            </div>
            <MiniLibraryMockup />
          </div>
        ) : section === 'smart' ? (
          <SmartPlaylists
            key={user.userId}
            userId={user.userId}
            songs={librarySongs}
            cloudSongs={cloudSongs}
            likedIds={likedIds}
            playTimes={recentPlayTimeMap}
            loading={loadingLibrary}
            onRefresh={() => void loadLibraryData(true)}
            onPlaySongs={onPlaySongs}
            renderSongList={renderSongList}
          />
        ) : section === 'artists' ? (
          <div key="artists" className="am-library-split flex h-full overflow-hidden am-panel-enter">
            <div className="w-[clamp(148px,21cqw,224px)] shrink-0 border-r border-[var(--am-border-subtle)] flex flex-col overflow-hidden">
              <div className="am-artist-filter p-3 border-b border-[var(--am-border-subtle)]">
                <SearchField value={query} placeholder="筛选艺人" onChange={setQuery} className="w-full" />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[var(--am-border-subtle)]/40 am-fade-y-tight">
                {loadingLibrary && filteredArtists.length === 0 ? (
                  <div className="p-2 space-y-2" aria-hidden="true">
                    {Array.from({ length: 8 }, (_, idx) => (
                      <div key={idx} className="px-1.5 py-1 flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full am-shimmer shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-3 w-3/4 rounded-none am-shimmer" />
                          <div className="h-2 w-1/2 rounded-none am-shimmer" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredArtists.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--am-text-faint)]">暂无艺人</p>
                ) : (
                  filteredArtists.map((artist) => {
                    const active = activeArtist?.id === artist.id
                    return (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => setSelectedArtistId(artist.id)}
                        className={`w-full px-3 py-2 rounded-none border-l-2 flex items-center gap-2.5 text-left transition cursor-pointer ${
                          active
                            ? 'border-l-[var(--am-accent)] bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)]'
                            : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                        }`}
                      >
                        <SmoothImage
                          src={normalizeImgUrl(artist.avatarUrl, '80y80')}
                          alt={artist.name}
                          wrapperClassName="w-8 h-8 rounded-full shrink-0 bg-[var(--am-bg-surface)]"
                          className="w-full h-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium truncate">{artist.name}</div>
                          <div className="text-[10.5px] text-[var(--am-text-faint)] tabular-nums">
                            {artist.songs.length > 0 ? `${artist.songs.length} 首歌曲` : '已关注'}
                          </div>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
            <div className="flex-1 min-w-0 h-full overflow-y-auto px-7 py-6 space-y-6 am-fade-y">
              {activeArtist ? (
                <div key={activeArtist.id} className="space-y-6 am-panel-enter">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <SmoothImage
                        src={normalizeImgUrl(activeArtist.avatarUrl, '140y140')}
                        alt={activeArtist.name}
                        wrapperClassName="w-16 h-16 rounded-full shrink-0 bg-[var(--am-bg-surface)]"
                        className="w-full h-full object-cover"
                      />
                      <div className="min-w-0">
                        <h1 className="text-[24px] font-bold tracking-tight text-[var(--am-text-primary)] truncate">
                          {activeArtist.name}
                        </h1>
                        <p className="text-xs text-[var(--am-text-muted)] mt-0.5 tabular-nums">
                          {activeArtist.songs.length} 首歌曲 · {activeArtist.albums.length} 张专辑
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeArtist.songs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onPlaySongs(activeArtist.songs[0], activeArtist.songs)}
                          className="h-8 px-3.5 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" /> 播放
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenArtist(activeArtist.id)}
                        className="h-8 px-3 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs text-[var(--am-text-secondary)] am-press cursor-pointer"
                      >
                        查看主页
                      </button>
                    </div>
                  </div>
                  {activeArtist.albums.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">专辑</h2>
                      <AlbumGrid key={activeArtist.id} items={activeArtist.albums} onSelect={onOpenAlbum} stagger />
                    </div>
                  )}
                  {activeArtist.songs.length > 0 && (
                    <div key={`artist-songs-${activeArtist.id}`} className="space-y-2">
                      <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">歌曲</h2>
                      {renderSongList(activeArtist.songs)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-20 text-center text-xs text-[var(--am-text-faint)]">
                  选择左侧艺人查看歌曲与专辑
                </div>
              )}
            </div>
          </div>
        ) : section === 'genres' ? (
          <div key="genres" className="am-library-split flex h-full overflow-hidden am-panel-enter">
            <div className="w-[clamp(130px,20cqw,200px)] shrink-0 border-r border-[var(--am-border-subtle)] overflow-y-auto py-2 am-fade-y-tight">
              <div className="px-3.5 py-1.5 text-[11px] font-semibold text-[var(--am-text-muted)]">
                类型与分类
              </div>
              {libraryGenres.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--am-text-faint)]">暂无分类</p>
              ) : (
                libraryGenres.map((genre) => {
                  const active = activeGenre?.name === genre.name
                  const count = genre.songs.length + genre.playlists.length
                  return (
                    <button
                      key={genre.name}
                      type="button"
                      onClick={() => setSelectedGenreName(genre.name)}
                      className={`w-full px-3 py-1.5 rounded-none border-l-2 flex items-center justify-between gap-2 text-left text-[12.5px] transition cursor-pointer ${
                        active
                          ? 'border-l-[var(--am-accent)] bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)] font-medium'
                          : 'border-l-transparent text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface)]'
                      }`}
                    >
                      <span className="truncate">{genre.name}</span>
                      <span className="text-[10.5px] text-[var(--am-text-faint)] tabular-nums shrink-0">
                        {count}
                      </span>
                    </button>
                  )
                })
              )}
            </div>
            <div className="flex-1 min-w-0 h-full overflow-y-auto px-7 py-6 space-y-6 am-fade-y">
              {activeGenre ? (
                <div key={activeGenre.name} className="space-y-6 am-panel-enter">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <h1 className="text-[24px] font-bold tracking-tight text-[var(--am-text-primary)]">
                        {activeGenre.name}
                      </h1>
                      <p className="text-xs text-[var(--am-text-muted)] mt-0.5 tabular-nums">
                        {activeGenre.playlists.length > 0 && `${activeGenre.playlists.length} 个歌单`}
                        {activeGenre.playlists.length > 0 && activeGenre.songs.length > 0 && ' · '}
                        {activeGenre.songs.length > 0 && `${activeGenre.songs.length} 首歌曲`}
                      </p>
                    </div>
                    {activeGenre.songs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlaySongs(activeGenre.songs[0], activeGenre.songs)}
                        className="h-8 px-3.5 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> 播放全部
                      </button>
                    )}
                  </div>
                  {activeGenre.playlists.length > 0 && (
                    <PlaylistGrid
                      items={activeGenre.playlists}
                      onSelect={(id) => void openLibraryPlaylist(id)}
                    />
                  )}
                  {activeGenre.songs.length > 0 && (
                    <div key={`genre-songs-${activeGenre.name}`}>
                      {renderSongList(activeGenre.songs)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-20 text-center text-xs text-[var(--am-text-faint)]">
                  暂无分类内容
                </div>
              )}
            </div>
          </div>
        ) : (
          <div key={section} className="h-full overflow-y-auto px-7 lg:px-10 py-7 space-y-6 am-fade-y am-panel-enter">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
                  {section === 'recent' ? '最近播放' : section === 'albums' ? '专辑' : '歌曲'}
                </h1>
                <p className="text-xs text-[var(--am-text-muted)] mt-0.5 tabular-nums">
                  {loadingLibrary && section !== 'recent'
                    ? '正在同步资料库...'
                    : section === 'albums'
                      ? `${filteredAlbums.length} 张专辑`
                      : section === 'songs'
                        ? `${filteredSongs.length} 首歌曲`
                        : `${recentAlbums.length} 张专辑 · ${recentSongs.length} 首歌曲`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {section !== 'recent' && (
                  <SearchField
                    value={query}
                    placeholder={section === 'albums' ? '筛选专辑' : '筛选歌曲、艺人、专辑'}
                    onChange={setQuery}
                  />
                )}
                {section === 'songs' && (
                  <>
                    <CustomSelect<LibrarySongSort>
                      value={songSort}
                      ariaLabel="排序方式"
                      className="min-w-[104px]"
                      menuMinWidth={132}
                      options={[
                        { value: 'default', label: '默认排序' },
                        { value: 'name', label: '按歌名' },
                        { value: 'artist', label: '按艺人' },
                        { value: 'album', label: '按专辑' },
                      ]}
                      onChange={setSongSort}
                    />
                    {filteredSongs.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => playShuffled(filteredSongs)}
                          className="h-8 px-3 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                        >
                          <Shuffle className="w-3.5 h-3.5 text-[var(--am-accent)]" /> 随机
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlaySongs(filteredSongs[0], filteredSongs)}
                          className="h-8 px-3.5 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" /> 播放全部
                        </button>
                      </>
                    )}
                  </>
                )}
                <button
                  type="button"
                  title="刷新资料库"
                  onClick={() => {
                    void loadLibraryData(true)
                    onRefreshRecent?.()
                  }}
                  disabled={loadingLibrary}
                  className="h-8 w-8 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] inline-flex items-center justify-center text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingLibrary ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {section === 'recent' && (
              <>
                {loadingLibrary && recentAlbums.length === 0 ? (
                  <div className="space-y-3">
                    <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)]">
                      专辑
                    </h2>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,136px),1fr))] gap-5">
                      {Array.from({ length: 14 }, (_, idx) => (
                        <div key={idx} className="space-y-2.5">
                          <div className="aspect-square rounded-[4px] am-shimmer" />
                          <div className="h-3 w-3/4 rounded-none am-shimmer" />
                          <div className="h-2.5 w-1/2 rounded-none am-shimmer" />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  (recentAlbums.length > 0 || userPlaylists.length > 0) && (
                    <div
                      key={`recent-albums-${recentAlbums[0]?.id ?? 'playlists'}`}
                      className="space-y-3"
                    >
                      <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)]">
                        {userPlaylists.length > 0 ? '专辑与歌单' : '专辑'}
                      </h2>
                      <AlbumGrid
                        items={recentAlbums.slice(0, 14).map((a) => ({
                          id: a.id,
                          name: a.name,
                          picUrl: a.picUrl,
                          publishTime: a.publishTime,
                          size: a.trackCount,
                          artist: { id: 0, name: a.artistName },
                        }))}
                        onSelect={onOpenAlbum}
                        stagger
                        trailing={
                          userPlaylists.length > 0 ? (
                            <PlaylistSpiralStack
                              playlists={userPlaylists}
                              onSelectPlaylist={(id) => void openLibraryPlaylist(id)}
                              animationDelayMs={Math.min(recentAlbums.length, 14) * 32}
                            />
                          ) : undefined
                        }
                      />
                    </div>
                  )
                )}
                <div
                  key={`recent-songs-${recentSongs.length > 0 ? recentSongs[0].id : 'empty'}`}
                  className="space-y-3 am-view-enter"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)]">
                      歌曲
                    </h2>
                    {recentSongs.length > 30 && (
                      <button
                        type="button"
                        onClick={() => setShowAllRecent((v) => !v)}
                        className="text-xs text-[var(--am-accent)] hover:underline cursor-pointer"
                      >
                        {showAllRecent ? '收起' : `查看全部 (${recentSongs.length})`}
                      </button>
                    )}
                  </div>
                  {recentSongs.length > 0 ? (
                    renderSongList(showAllRecent ? recentSongs : recentSongs.slice(0, 30))
                  ) : loadingLibrary ? (
                    <SongListSkeleton rows={6} />
                  ) : (
                    <p className="py-12 text-center text-xs text-[var(--am-text-faint)]">
                      暂时还没有播放记录
                    </p>
                  )}
                </div>
              </>
            )}

            {section === 'albums' && (
              filteredAlbums.length > 0 ? (
                <AlbumGrid
                  items={filteredAlbums.map((a) => ({
                    id: a.id,
                    name: a.name,
                    picUrl: a.picUrl,
                    publishTime: a.publishTime,
                    size: a.trackCount,
                    artist: { id: 0, name: a.artistName },
                  }))}
                  onSelect={onOpenAlbum}
                  stagger
                />
              ) : (
                <p className="py-16 text-center text-xs text-[var(--am-text-faint)]">
                  {loadingLibrary ? '加载专辑中...' : '暂无匹配专辑'}
                </p>
              )
            )}

            {section === 'songs' && (
              filteredSongs.length > 0 ? (
                renderSongList(filteredSongs)
              ) : loadingLibrary ? (
                <SongListSkeleton rows={10} />
              ) : (
                <p className="py-16 text-center text-xs text-[var(--am-text-faint)]">
                  暂无匹配歌曲
                </p>
              )
            )}
          </div>
        )}
      </section>
    </div>
  )
}
