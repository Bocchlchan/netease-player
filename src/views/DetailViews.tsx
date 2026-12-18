import { useMemo, useState } from 'react'
import {
  CheckSquare,
  Download,
  FolderPlus,
  Heart,
  HeartPulse,
  MessageSquare,
  Pencil,
  Play,
  Search,
  Share2,
  Shuffle,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react'
import {
  getSongArtists,
  getSongDurationMs,
  normalizeImgUrl,
  type Album,
  type Artist,
  type DjRadio,
  type PlaylistDetail,
  type Song,
} from '../api/netease'
import type { CommentTarget } from '../components/CommentDrawer'
import { AlbumGrid, ArtistGrid, MvGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import { openCopyMenu } from '../store/contextMenuStore'
import type {
  ActiveAlbumState,
  ActiveArtistState,
  ActivePodcastState,
  RenderSongListFn,
} from './types'

export function PodcastDetailView({
  activePodcast,
  isSub,
  subBusy,
  onPlaySongs,
  onToggleSubscribePodcast,
  onShare,
  renderSongList,
}: {
  activePodcast: ActivePodcastState
  isSub: boolean
  subBusy: boolean
  onPlaySongs: (song: Song, queue: Song[]) => void
  onToggleSubscribePodcast: (radio: DjRadio, currentlySub: boolean) => void
  onShare: (target: ShareTarget) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex flex-col sm:flex-row sm:items-end gap-6 mb-8">
        <SmoothImage
          src={normalizeImgUrl(activePodcast.radio.picUrl, '400y400')}
          alt={activePodcast.radio.name}
          wrapperClassName="w-52 h-52 rounded-xl ring-1 ring-[var(--am-border)] shrink-0"
          className="w-full h-full object-cover"
        />
        <div className="min-w-0 pb-1">
          <h1 className="text-2xl font-bold text-[var(--am-text-primary)] tracking-tight">
            {activePodcast.radio.name}
          </h1>
          <p className="text-[13px] text-[var(--am-accent)] font-medium mt-1">
            {activePodcast.radio.dj?.nickname ?? '播客电台'}
          </p>
          <p className="text-xs text-[var(--am-text-muted)] mt-2 line-clamp-2 max-w-xl">
            {activePodcast.radio.desc || '暂无简介'}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                if (activePodcast.episodes.length > 0) {
                  onPlaySongs(activePodcast.episodes[0], activePodcast.episodes)
                }
              }}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> 播放全部 ({activePodcast.episodes.length}
              )
            </button>
            <button
              onClick={() => onToggleSubscribePodcast(activePodcast.radio, isSub)}
              disabled={subBusy}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-lg text-[13px] font-semibold am-press cursor-pointer disabled:opacity-60 ${
                isSub
                  ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.3)]'
                  : 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-secondary)]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isSub ? 'fill-current' : ''}`} />
              {isSub ? '已订阅电台' : '订阅电台'}
            </button>
            <button
              onClick={() =>
                onShare({
                  type: 'djradio',
                  id: activePodcast.radio.id,
                  title: activePodcast.radio.name,
                  subtitle: activePodcast.radio.dj?.nickname ?? '播客电台',
                  cover: activePodcast.radio.picUrl,
                  url: `https://music.163.com/#/djradio?id=${activePodcast.radio.id}`,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" /> 分享
            </button>
          </div>
        </div>
      </div>
      {renderSongList(activePodcast.episodes, activePodcast.radio.picUrl)}
    </div>
  )
}

export function AlbumDetailView({
  activeAlbum,
  albumSubBusy,
  onPlaySongs,
  onOpenArtist,
  onToggleSubscribeAlbum,
  onDownloadAll,
  onShare,
  onOpenComments,
  renderSongList,
}: {
  activeAlbum: ActiveAlbumState & { album: Album }
  albumSubBusy: boolean
  onPlaySongs: (song: Song, queue: Song[]) => void
  onOpenArtist: (id: number) => void
  onToggleSubscribeAlbum: (album: Album, currentlySub: boolean) => void
  onDownloadAll: (songs: Song[]) => void
  onShare: (target: ShareTarget) => void
  onOpenComments: (target: CommentTarget) => void
  renderSongList: RenderSongListFn
}) {
  const { album } = activeAlbum
  return (
    <div className="w-full">
      <div className="flex flex-col sm:flex-row sm:items-end gap-6 mb-8">
        <SmoothImage
          src={normalizeImgUrl(album.picUrl, '400y400')}
          alt={album.name}
          wrapperClassName="w-52 h-52 rounded-xl ring-1 ring-[var(--am-border)] shrink-0"
          className="w-full h-full object-cover"
        />
        <div className="min-w-0 pb-1">
          <h1
            onContextMenu={(e) =>
              openCopyMenu(e, [
                {
                  label: `复制专辑「${album.name}」`,
                  value: album.name,
                  toastLabel: '专辑',
                },
              ])
            }
            className="text-2xl font-bold text-[var(--am-text-primary)] tracking-tight"
          >
            {album.name}
          </h1>
          {album.artist && (
            <button
              onClick={() => onOpenArtist(album.artist!.id)}
              onContextMenu={(e) =>
                openCopyMenu(e, [
                  {
                    label: `复制歌手「${album.artist!.name}」`,
                    value: album.artist!.name,
                    toastLabel: '歌手',
                  },
                ])
              }
              className="text-[13px] text-[var(--am-accent)] font-medium mt-1 hover:opacity-80 cursor-pointer"
            >
              {album.artist.name}
            </button>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                if (activeAlbum.songs.length > 0) {
                  onPlaySongs(activeAlbum.songs[0], activeAlbum.songs)
                }
              }}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> 播放专辑
            </button>
            <button
              onClick={() => onToggleSubscribeAlbum(album, Boolean(activeAlbum.isSub))}
              disabled={albumSubBusy}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-lg text-[13px] font-semibold am-press cursor-pointer disabled:opacity-60 ${
                activeAlbum.isSub
                  ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.3)]'
                  : 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-secondary)]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${activeAlbum.isSub ? 'fill-current' : ''}`} />
              {activeAlbum.isSub ? '已收藏专辑' : '收藏专辑'}
            </button>
            <button
              onClick={() => onDownloadAll(activeAlbum.songs)}
              disabled={activeAlbum.songs.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> 下载全部
            </button>
            <button
              onClick={() =>
                onShare({
                  type: 'album',
                  id: album.id,
                  title: album.name,
                  subtitle: album.artist?.name,
                  cover: album.picUrl,
                  url: `https://music.163.com/#/album?id=${album.id}`,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" /> 分享
            </button>
            <button
              onClick={() =>
                onOpenComments({
                  type: 'album',
                  id: album.id,
                  title: album.name,
                  subtitle: album.artist?.name,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" /> 评论
            </button>
          </div>
        </div>
      </div>
      {renderSongList(activeAlbum.songs, album.picUrl)}
    </div>
  )
}

export function ArtistDetailView({
  activeArtist,
  artistTab,
  followBusy,
  onSelectTab,
  onPlaySongs,
  onToggleFollowArtist,
  onShare,
  onOpenAlbum,
  onOpenArtist,
  onOpenMv,
  renderSongList,
}: {
  activeArtist: ActiveArtistState & { artist: Artist }
  artistTab: 'music' | 'mv' | 'about'
  followBusy: boolean
  onSelectTab: (tab: 'music' | 'mv' | 'about') => void
  onPlaySongs: (song: Song, queue: Song[]) => void
  onToggleFollowArtist: (artist: Artist, currentlyFollowed: boolean) => void
  onShare: (target: ShareTarget) => void
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenMv: (mvId: number) => void
  renderSongList: RenderSongListFn
}) {
  const artist = activeArtist.artist
  const prof = activeArtist.profile
  const isFollowed = Boolean(prof?.isFollowed ?? artist.followed)
  const heroCover = prof?.coverUrl ?? artist.picUrl ?? artist.img1v1Url ?? ''
  const aliasList = [
    ...(prof?.alias ?? artist.alias ?? []),
    ...(prof?.transNames ?? artist.transNames ?? []),
  ].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
  const briefText = prof?.briefDesc || artist.briefDesc || ''
  const introSections = prof?.introduction ?? []
  const fansCnt = prof?.fansCount
  const fansText =
    typeof fansCnt === 'number'
      ? fansCnt >= 100000000
        ? `${(fansCnt / 100000000).toFixed(2)} 亿`
        : fansCnt >= 10000
          ? `${(fansCnt / 10000).toFixed(1)} 万`
          : fansCnt.toLocaleString()
      : null
  const musicCount = prof?.musicSize ?? artist.musicSize
  const albumCount = prof?.albumSize ?? artist.albumSize
  const mvCount = prof?.mvSize ?? artist.mvSize ?? prof?.videoCount

  return (
    <div className="w-full space-y-8">
      <div>
        <div className="relative rounded-2xl overflow-hidden bg-[var(--am-hero-bg)] border border-[var(--am-border)] p-7 flex flex-col sm:flex-row items-center gap-7">
          {heroCover && (
            <div
              className="absolute inset-0 bg-cover bg-center scale-125 blur-3xl pointer-events-none"
              style={{
                backgroundImage: `url(${normalizeImgUrl(heroCover, '120y120')})`,
                opacity: 'var(--am-hero-img-opacity)',
              }}
            />
          )}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ backgroundImage: 'var(--am-hero-scrim)' }}
          />
          <SmoothImage
            src={normalizeImgUrl(artist.picUrl ?? artist.img1v1Url ?? heroCover, '400y400')}
            alt={artist.name}
            wrapperClassName="relative z-10 w-40 h-40 rounded-full ring-2 ring-[var(--am-border)] shrink-0"
            className="w-full h-full object-cover"
          />
          <div className="relative z-10 min-w-0 flex-1 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1.5">
              <span className="text-[11px] font-semibold text-[var(--am-text-muted)]">
                艺人主页
              </span>
              {prof?.identifyDesc && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-[11px] text-[var(--am-text-secondary)]">
                  {prof.identifyDesc}
                </span>
              )}
              {isFollowed && prof?.followDayText && (
                <span className="px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.16)] text-[var(--am-accent)] text-[11px] font-medium">
                  {prof.followDayText}
                </span>
              )}
            </div>
            <h1
              onContextMenu={(e) =>
                openCopyMenu(e, [
                  {
                    label: `复制歌手「${artist.name}」`,
                    value: artist.name,
                    toastLabel: '歌手',
                  },
                ])
              }
              className="text-3xl sm:text-4xl font-bold text-[var(--am-text-primary)] tracking-tight"
            >
              {artist.name}
            </h1>
            {aliasList.length > 0 && (
              <p className="text-xs text-[var(--am-text-muted)] mt-1 truncate">
                {aliasList.join(' / ')}
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-xs text-[var(--am-text-muted)] tabular-nums">
              {fansText && (
                <span>
                  粉丝{' '}
                  <strong className="text-[var(--am-text-primary)] font-semibold">
                    {fansText}
                  </strong>
                </span>
              )}
              {typeof musicCount === 'number' && musicCount > 0 && (
                <span>
                  单曲{' '}
                  <strong className="text-[var(--am-text-primary)] font-semibold">
                    {musicCount}
                  </strong>
                </span>
              )}
              {typeof albumCount === 'number' && albumCount > 0 && (
                <span>
                  专辑{' '}
                  <strong className="text-[var(--am-text-primary)] font-semibold">
                    {albumCount}
                  </strong>
                </span>
              )}
              {typeof mvCount === 'number' && mvCount > 0 && (
                <span>
                  MV{' '}
                  <strong className="text-[var(--am-text-primary)] font-semibold">
                    {mvCount}
                  </strong>
                </span>
              )}
            </div>
            {briefText && (
              <p
                onClick={() => onSelectTab('about')}
                title="点击查看完整艺人资料"
                className="text-xs text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] mt-2.5 line-clamp-2 max-w-2xl cursor-pointer transition"
              >
                {briefText}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <button
                onClick={() => {
                  if (activeArtist.hotSongs.length > 0) {
                    onPlaySongs(activeArtist.hotSongs[0], activeArtist.hotSongs)
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> 播放热门歌曲
              </button>
              <button
                onClick={() => {
                  if (activeArtist.hotSongs.length > 0) {
                    const r = Math.floor(Math.random() * activeArtist.hotSongs.length)
                    onPlaySongs(activeArtist.hotSongs[r], activeArtist.hotSongs)
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-[var(--am-accent)]" /> 随机播放
              </button>
              <button
                onClick={() => onToggleFollowArtist(artist, isFollowed)}
                disabled={followBusy}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold am-press cursor-pointer disabled:opacity-60 transition ${
                  isFollowed
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.35)] hover:bg-[rgba(var(--am-accent-rgb),0.22)]'
                    : 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-primary)]'
                }`}
              >
                {isFollowed ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" /> 已关注
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" /> 关注艺人
                  </>
                )}
              </button>
              <button
                onClick={() =>
                  onShare({
                    type: 'artist',
                    id: artist.id,
                    title: artist.name,
                    subtitle: '歌手',
                    cover: artist.cover ?? artist.picUrl ?? artist.img1v1Url,
                    url: `https://music.163.com/#/artist?id=${artist.id}`,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> 分享
              </button>
            </div>
          </div>
        </div>
      </div>

      <SegmentedTabs<'music' | 'mv' | 'about'>
        items={[
          { value: 'music', label: '音乐作品' },
          { value: 'mv', label: `MV (${activeArtist.mvs.length})` },
          { value: 'about', label: '艺人资料' },
        ]}
        value={artistTab}
        onChange={onSelectTab}
        ariaLabel="艺人详情分类"
      />

      {artistTab === 'music' ? (
        <div className="space-y-10">
          <section>
            <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)] mb-4">
              热门歌曲 ({activeArtist.hotSongs.length})
            </h2>
            {renderSongList(activeArtist.hotSongs)}
          </section>
          {activeArtist.albums.length > 0 && (
            <section>
              <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)] mb-4">
                专辑 ({activeArtist.albums.length})
              </h2>
              <AlbumGrid items={activeArtist.albums} onSelect={onOpenAlbum} />
            </section>
          )}
          {activeArtist.similar.length > 0 && (
            <section>
              <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)] mb-4">
                相似艺人
              </h2>
              <ArtistGrid items={activeArtist.similar.slice(0, 12)} onSelect={onOpenArtist} />
            </section>
          )}
        </div>
      ) : artistTab === 'mv' ? (
        <MvGrid items={activeArtist.mvs} onSelect={onOpenMv} />
      ) : (
        <div className="space-y-5 max-w-4xl">
          {briefText && (
            <section className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] p-6">
              <h3 className="text-[15px] font-semibold text-[var(--am-text-primary)] mb-3">
                个人简介
              </h3>
              <p className="text-[13px] text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-line select-text">
                {briefText}
              </p>
            </section>
          )}
          {introSections.map((sec, idx) => (
            <section
              key={`${sec.ti}-${idx}`}
              className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] p-6"
            >
              <h3 className="text-[15px] font-semibold text-[var(--am-text-primary)] mb-3">
                {sec.ti}
              </h3>
              <p className="text-[13px] text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-line select-text">
                {sec.txt}
              </p>
            </section>
          ))}
          {!briefText && introSections.length === 0 && (
            <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] py-14 text-center text-sm text-[var(--am-text-faint)]">
              暂无更多艺人详细介绍
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function PlaylistDetailView({
  activePlaylist,
  isLikedPlaylist,
  isOwnedPlaylist,
  isHeartbeatMode,
  startingHeartbeat,
  onPlaySongs,
  onStartHeartbeat,
  onToggleSubscribePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  onRemoveSongsFromPlaylist,
  onAddSongsToPlaylist,
  onDownloadAll,
  onShare,
  onOpenComments,
  renderSongList,
}: {
  activePlaylist: PlaylistDetail
  isLikedPlaylist: boolean
  isOwnedPlaylist: boolean
  isHeartbeatMode: boolean
  startingHeartbeat: boolean
  onPlaySongs: (song: Song, queue: Song[]) => void
  onStartHeartbeat: () => void
  onToggleSubscribePlaylist: (playlist: PlaylistDetail) => void
  onEditPlaylist: (playlist: PlaylistDetail) => void
  onDeletePlaylist: (playlist: PlaylistDetail) => void
  onRemoveSongsFromPlaylist: (playlistId: number, songs: Song[]) => void
  onAddSongsToPlaylist: (songs: Song[]) => void
  onDownloadAll: (songs: Song[]) => void
  onShare: (target: ShareTarget) => void
  onOpenComments: (target: CommentTarget) => void
  renderSongList: RenderSongListFn
}) {
  const [filterText, setFilterText] = useState('')
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'artist' | 'duration'>('default')
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())

  const displayedTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    const filtered = q
      ? activePlaylist.tracks.filter((s) => {
          const name = s.name.toLowerCase()
          const artists = getSongArtists(s).toLowerCase()
          const album = (s.al?.name ?? s.album?.name ?? '').toLowerCase()
          return name.includes(q) || artists.includes(q) || album.includes(q)
        })
      : activePlaylist.tracks
    if (sortBy === 'default') return filtered
    const copy = [...filtered]
    if (sortBy === 'name') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    } else if (sortBy === 'artist') {
      copy.sort((a, b) => getSongArtists(a).localeCompare(getSongArtists(b), 'zh-CN'))
    } else if (sortBy === 'duration') {
      copy.sort((a, b) => getSongDurationMs(b) - getSongDurationMs(a))
    }
    return copy
  }, [activePlaylist.tracks, filterText, sortBy])

  const selectedSongs = useMemo(
    () => displayedTracks.filter((s) => selectedIds.has(s.id)),
    [displayedTracks, selectedIds],
  )

  const toggleSelect = (songId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(songId)) next.delete(songId)
      else next.add(songId)
      return next
    })
  }

  return (
    <div className="w-full">
      <div className="flex flex-col sm:flex-row sm:items-end gap-7 mb-6">
        <SmoothImage
          src={normalizeImgUrl(activePlaylist.coverImgUrl, '400y400')}
          alt={activePlaylist.name}
          priority="high"
          wrapperClassName="w-56 h-56 rounded-2xl ring-1 ring-[var(--am-border)] shrink-0"
          className="w-full h-full object-cover"
        />
        <div className="min-w-0 pb-1 flex-1">
          <h1 className="text-[26px] sm:text-[30px] font-bold text-[var(--am-text-primary)] tracking-[-0.02em] leading-snug">
            {activePlaylist.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[13px] mt-1.5">
            <span className="text-[var(--am-accent)] font-medium">
              {activePlaylist.creator?.nickname ?? '网易云歌单'}
            </span>
            <span className="text-[var(--am-text-faint)]">·</span>
            <span className="text-[var(--am-text-muted)] tabular-nums">
              {activePlaylist.tracks.length} 首歌曲
            </span>
            {(activePlaylist.tags ?? []).map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[var(--am-text-muted)]"
              >
                {tag}
              </span>
            ))}
          </div>
          <p className="text-xs text-[var(--am-text-muted)] leading-relaxed mt-2.5 line-clamp-2 max-w-2xl">
            {activePlaylist.description || '暂无简介'}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => {
                if (displayedTracks.length > 0) {
                  onPlaySongs(displayedTracks[0], displayedTracks)
                }
              }}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] shadow-sm am-press cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> 播放
            </button>
            <button
              onClick={() => {
                if (displayedTracks.length > 0) {
                  const rand = Math.floor(Math.random() * displayedTracks.length)
                  onPlaySongs(displayedTracks[rand], displayedTracks)
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5 text-[var(--am-accent)]" /> 随机播放
            </button>
            {isLikedPlaylist && (
              <button
                onClick={onStartHeartbeat}
                disabled={startingHeartbeat}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-semibold am-press cursor-pointer disabled:opacity-60 ${
                  isHeartbeatMode
                    ? 'bg-[rgba(var(--am-accent-rgb),0.16)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.4)]'
                    : 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-primary)]'
                }`}
              >
                <HeartPulse
                  className={`w-3.5 h-3.5 text-[var(--am-accent)] ${
                    startingHeartbeat ? 'animate-pulse' : ''
                  }`}
                />
                {isHeartbeatMode ? '心动模式已开启' : '心动模式'}
              </button>
            )}
            {isOwnedPlaylist ? (
              !isLikedPlaylist && (
                <>
                  <button
                    onClick={() => onEditPlaylist(activePlaylist)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> 编辑歌单
                  </button>
                  <button
                    onClick={() => onDeletePlaylist(activePlaylist)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-rose-500/15 hover:text-rose-500 border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> 删除
                  </button>
                </>
              )
            ) : (
              <button
                onClick={() => onToggleSubscribePlaylist(activePlaylist)}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-semibold am-press cursor-pointer ${
                  activePlaylist.subscribed
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.3)]'
                    : 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-secondary)]'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${activePlaylist.subscribed ? 'fill-current' : ''}`} />
                {activePlaylist.subscribed ? '已收藏歌单' : '收藏歌单'}
              </button>
            )}
            <button
              onClick={() => onDownloadAll(displayedTracks)}
              disabled={displayedTracks.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> 下载全部
            </button>
            <button
              onClick={() =>
                onShare({
                  type: 'playlist',
                  id: activePlaylist.id,
                  title: activePlaylist.name,
                  subtitle: activePlaylist.creator?.nickname,
                  cover: activePlaylist.coverImgUrl ?? activePlaylist.picUrl,
                  url: `https://music.163.com/#/playlist?id=${activePlaylist.id}`,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" /> 分享
            </button>
            <button
              onClick={() =>
                onOpenComments({
                  type: 'playlist',
                  id: activePlaylist.id,
                  title: activePlaylist.name,
                  subtitle: activePlaylist.creator?.nickname,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" /> 评论
            </button>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--am-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="搜索歌单内歌曲..."
              className="w-52 h-8 bg-[var(--am-bg-surface)] border border-[var(--am-border)] rounded-lg pl-8 pr-3 text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
            />
          </div>
          <SegmentedTabs<'default' | 'name' | 'artist' | 'duration'>
            items={[
              { value: 'default', label: '默认' },
              { value: 'name', label: '歌名' },
              { value: 'artist', label: '歌手' },
              { value: 'duration', label: '时长' },
            ]}
            value={sortBy}
            onChange={setSortBy}
            size="sm"
            ariaLabel="歌单排序"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBatchMode((v) => !v)
              setSelectedIds(new Set())
            }}
            className={`h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium am-press cursor-pointer border transition ${
              batchMode
                ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-[rgba(var(--am-accent-rgb),0.3)]'
                : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border)] hover:text-[var(--am-text-primary)]'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>{batchMode ? '退出批量' : '批量操作'}</span>
          </button>
        </div>
      </div>

      {batchMode && (
        <div className="mb-3 px-3.5 py-2 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size === displayedTracks.length) {
                  setSelectedIds(new Set())
                } else {
                  setSelectedIds(new Set(displayedTracks.map((s) => s.id)))
                }
              }}
              className="font-medium text-[var(--am-accent)] hover:opacity-80 cursor-pointer"
            >
              {selectedIds.size === displayedTracks.length && displayedTracks.length > 0
                ? '取消全选'
                : `全选 (${displayedTracks.length})`}
            </button>
            <span className="text-[var(--am-text-muted)]">已选 {selectedSongs.length} 首</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={selectedSongs.length === 0}
              onClick={() => {
                if (selectedSongs.length > 0) onPlaySongs(selectedSongs[0], selectedSongs)
              }}
              className="h-7 px-2.5 rounded-md bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Play className="w-3 h-3 fill-current" /> 播放选中
            </button>
            <button
              type="button"
              disabled={selectedSongs.length === 0}
              onClick={() => onAddSongsToPlaylist(selectedSongs)}
              className="h-7 px-2.5 rounded-md bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-primary)] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <FolderPlus className="w-3 h-3" /> 收藏到歌单
            </button>
            <button
              type="button"
              disabled={selectedSongs.length === 0}
              onClick={() => onDownloadAll(selectedSongs)}
              className="h-7 px-2.5 rounded-md bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-primary)] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3 h-3" /> 下载选中
            </button>
            {isOwnedPlaylist && (
              <button
                type="button"
                disabled={selectedSongs.length === 0}
                onClick={() => {
                  onRemoveSongsFromPlaylist(activePlaylist.id, selectedSongs)
                  setSelectedIds(new Set())
                }}
                className="h-7 px-2.5 rounded-md bg-rose-500/15 text-rose-500 font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3 h-3" /> 移出歌单
              </button>
            )}
          </div>
        </div>
      )}

      {renderSongList(displayedTracks, undefined, undefined, {
        selectable: batchMode,
        selectedIds,
        onToggleSelect: toggleSelect,
        onRemoveFromPlaylist: isOwnedPlaylist
          ? (song) => onRemoveSongsFromPlaylist(activePlaylist.id, [song])
          : undefined,
      })}
    </div>
  )
}
