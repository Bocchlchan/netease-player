import { useState } from 'react'
import {
  normalizeImgUrl,
  toggleLikeDynamic,
  type Album,
  type Artist,
  type DjRadio,
  type DynamicEventItem,
  type MvItem,
  type PlaylistSummary,
  type Song,
  type UserProfile,
} from '../api/netease'
import type { CommentTarget } from '../components/CommentDrawer'
import { DynamicEventCard } from '../components/DynamicEventCard'
import { AlbumGrid, ArtistGrid, MvGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import { showToastMessage } from '../store/toastStore'
import type { FeaturedTab, RenderSongListFn } from './types'

const SQUARE_CATEGORIES = [
  '全部',
  '华语',
  '欧美',
  '日语',
  '韩语',
  '流行',
  '摇滚',
  '民谣',
  '电子',
  '说唱',
  '轻音乐',
  'ACG',
]

const ARTIST_AREAS = [
  { value: -1, label: '全部地区' },
  { value: 7, label: '华语' },
  { value: 96, label: '欧美' },
  { value: 8, label: '日本' },
  { value: 16, label: '韩国' },
]

const ARTIST_TYPES = [
  { value: -1, label: '全部类型' },
  { value: 1, label: '男歌手' },
  { value: 2, label: '女歌手' },
  { value: 3, label: '乐队组合' },
]

export function FeaturedView({
  featuredTab,
  toplists,
  squarePlaylists,
  squareCat,
  topArtists,
  artistArea,
  artistType,
  newAlbums,
  newSongs,
  topMvs,
  onSelectTab,
  onSelectSquareCat,
  onSelectArtistFilter,
  onOpenPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onOpenMv,
  renderSongList,
}: {
  featuredTab: FeaturedTab
  toplists: PlaylistSummary[]
  squarePlaylists: PlaylistSummary[]
  squareCat: string
  topArtists: Artist[]
  artistArea: number
  artistType: number
  newAlbums: Album[]
  newSongs: Song[]
  topMvs: MvItem[]
  onSelectTab: (tab: FeaturedTab) => void
  onSelectSquareCat: (cat: string) => void
  onSelectArtistFilter: (area: number, type: number) => void
  onOpenPlaylist: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenAlbum: (id: number) => void
  onOpenMv: (mvId: number) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] leading-tight text-[var(--am-text-primary)]">
          精选
        </h1>
        <SegmentedTabs<FeaturedTab>
          items={[
            { value: 'toplists', label: '排行榜' },
            { value: 'square', label: '歌单广场' },
            { value: 'artists', label: '歌手' },
            { value: 'newAlbums', label: '新碟' },
            { value: 'newSongs', label: '新歌' },
            { value: 'mvs', label: 'MV 排行' },
          ]}
          value={featuredTab}
          onChange={onSelectTab}
          ariaLabel="精选分类"
        />
      </div>

      {featuredTab === 'toplists' && <PlaylistGrid items={toplists} onSelect={onOpenPlaylist} />}
      {featuredTab === 'square' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {SQUARE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => onSelectSquareCat(cat)}
                className={`px-3 py-1 rounded-none border-b-2 text-xs font-medium am-press cursor-pointer transition ${
                  squareCat === cat
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-b-[var(--am-accent)]'
                    : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-b-transparent hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <PlaylistGrid items={squarePlaylists} onSelect={onOpenPlaylist} />
        </div>
      )}
      {featuredTab === 'artists' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-wrap gap-1.5">
              {ARTIST_AREAS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSelectArtistFilter(opt.value, artistType)}
                  className={`px-2.5 py-1 rounded-none border-b-2 text-xs font-medium cursor-pointer transition ${
                    artistArea === opt.value
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-b-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-b-transparent hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ARTIST_TYPES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onSelectArtistFilter(artistArea, opt.value)}
                  className={`px-2.5 py-1 rounded-none border-b-2 text-xs font-medium cursor-pointer transition ${
                    artistType === opt.value
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-b-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-b-transparent hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <ArtistGrid items={topArtists} onSelect={onOpenArtist} />
        </div>
      )}
      {featuredTab === 'newAlbums' && <AlbumGrid items={newAlbums} onSelect={onOpenAlbum} />}
      {featuredTab === 'newSongs' && renderSongList(newSongs)}
      {featuredTab === 'mvs' && <MvGrid items={topMvs} onSelect={onOpenMv} />}
    </div>
  )
}

export function DiscoverPodcastsView({
  hotRadios,
  onOpenPodcast,
}: {
  hotRadios: DjRadio[]
  onOpenPodcast: (radio: DjRadio) => void
}) {
  return (
    <div className="w-full space-y-6">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">播客</h1>
      <RadioGrid items={hotRadios} onSelect={onOpenPodcast} />
    </div>
  )
}

export function FollowingView({
  events,
  subArtists,
  follows,
  onPlaySong,
  onOpenAlbum,
  onOpenPlaylist,
  onOpenArtist,
  onOpenUserProfile,
  onOpenComments,
}: {
  events: DynamicEventItem[]
  subArtists: Artist[]
  follows: UserProfile[]
  onPlaySong?: (song: Song) => void
  onOpenAlbum?: (id: number) => void
  onOpenPlaylist?: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenUserProfile?: (uid: number) => void
  onOpenComments?: (target: CommentTarget) => void
}) {
  const [tab, setTab] = useState<'feed' | 'artists' | 'users'>('feed')
  const [likedOverrides, setLikedOverrides] = useState<Record<string, { liked: boolean; count: number }>>({})

  const handleLikeEvent = async (ev: DynamicEventItem) => {
    const threadId = ev.info?.threadId
    if (!threadId) return
    const curLiked = likedOverrides[threadId]?.liked ?? Boolean(ev.info?.liked)
    const curCount = likedOverrides[threadId]?.count ?? (ev.info?.likedCount ?? 0)
    const nextLiked = !curLiked
    try {
      const ok = await toggleLikeDynamic(threadId, nextLiked)
      if (ok) {
        setLikedOverrides((prev) => ({
          ...prev,
          [threadId]: {
            liked: nextLiked,
            count: Math.max(0, curCount + (nextLiked ? 1 : -1)),
          },
        }))
      }
    } catch {
      showToastMessage('点赞动态失败')
    }
  }

  return (
    <div className="w-full max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">关注</h1>
        <SegmentedTabs<'feed' | 'artists' | 'users'>
          items={[
            { value: 'feed', label: `动态 (${events.length})` },
            { value: 'artists', label: `歌手 (${subArtists.length})` },
            { value: 'users', label: `用户 (${follows.length})` },
          ]}
          value={tab}
          onChange={setTab}
          ariaLabel="关注分类"
        />
      </div>

      <div key={tab} className="am-panel-enter">
      {tab === 'feed' && (
        <div
          className={
            subArtists.length > 0 || follows.length > 0
              ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start'
              : 'max-w-3xl mx-auto'
          }
        >
          <div className="space-y-4 min-w-0">
            {events.length === 0 ? (
              <p className="text-sm text-[var(--am-text-faint)] py-14 text-center am-plate bg-[var(--am-bg-card)]">
                暂无关注动态
              </p>
            ) : (
              events.map((ev, evIdx) => {
                const threadId = ev.info?.threadId
                const isLiked = threadId
                  ? (likedOverrides[threadId]?.liked ?? Boolean(ev.info?.liked))
                  : false
                const likeCount = threadId
                  ? (likedOverrides[threadId]?.count ?? (ev.info?.likedCount ?? 0))
                  : 0
                return (
                  <DynamicEventCard
                    key={ev.id}
                    ev={ev}
                    idx={evIdx}
                    isLiked={isLiked}
                    likeCount={likeCount}
                    onLike={(item) => void handleLikeEvent(item)}
                    onPlaySong={onPlaySong}
                    onOpenAlbum={onOpenAlbum}
                    onOpenPlaylist={onOpenPlaylist}
                    onOpenUserProfile={onOpenUserProfile}
                    onOpenComments={onOpenComments}
                  />
                )
              })
          )}
          </div>

          {(subArtists.length > 0 || follows.length > 0) && (
            <aside className="space-y-4 lg:sticky lg:top-0">
              {subArtists.length > 0 && (
                <div className="p-4 am-plate bg-[var(--am-bg-card)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">
                      关注的歌手
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('artists')}
                      className="text-[11px] text-[var(--am-text-muted)] hover:text-[var(--am-accent)] cursor-pointer transition"
                    >
                      查看全部 ({subArtists.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2.5">
                    {subArtists.slice(0, 8).map((artist) => (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => onOpenArtist(artist.id)}
                        className="group relative hover:z-10 text-center cursor-pointer min-w-0 focus:outline-none focus-visible:outline-none"
                      >
                        <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-1.5 group-hover:scale-110 group-hover:shadow-[0_10px_22px_rgba(0,0,0,0.42)] group-active:scale-95 group-active:shadow-[0_3px_8px_rgba(0,0,0,0.32)] group-active:duration-100 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] mx-auto">
                          <SmoothImage
                            src={normalizeImgUrl(artist.picUrl ?? artist.img1v1Url, '120y120')}
                            alt={artist.name}
                            wrapperClassName="w-full h-full rounded-full"
                            className="w-full h-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105 group-active:scale-100 group-active:duration-100"
                          />
                        </div>
                        <p className="text-[11px] text-[var(--am-text-secondary)] group-hover:text-[var(--am-text-primary)] truncate transition-colors duration-200">
                          {artist.name}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {follows.length > 0 && (
                <div className="p-4 am-plate bg-[var(--am-bg-card)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">
                      关注的用户
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('users')}
                      className="text-[11px] text-[var(--am-text-muted)] hover:text-[var(--am-accent)] cursor-pointer transition"
                    >
                      查看全部 ({follows.length})
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--am-border-subtle)]">
                    {follows.slice(0, 8).map((u) => (
                      <button
                        key={u.userId}
                        type="button"
                        onClick={() => onOpenUserProfile?.(u.userId)}
                        className="w-full px-2 py-1.5 rounded-none hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 text-left transition cursor-pointer"
                      >
                        <SmoothImage
                          src={normalizeImgUrl(u.avatarUrl, '80y80')}
                          alt={u.nickname}
                          wrapperClassName="w-7 h-7 rounded-full shrink-0 bg-[var(--am-bg-surface)]"
                          className="w-full h-full object-cover"
                        />
                        <span className="text-xs font-medium text-[var(--am-text-secondary)] truncate">
                          {u.nickname}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {tab === 'artists' &&
        (subArtists.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-8 text-center am-plate bg-[var(--am-bg-card)]">
            暂无关注的歌手
          </p>
        ) : (
          <ArtistGrid items={subArtists} onSelect={onOpenArtist} />
        ))}

      {tab === 'users' &&
        (follows.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-8 text-center am-plate bg-[var(--am-bg-card)]">
            暂无关注的用户
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-5">
            {follows.map((u) => (
              <button
                key={u.userId}
                type="button"
                onClick={() => onOpenUserProfile?.(u.userId)}
                className="group text-center cursor-pointer"
              >
                <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2 shadow-[var(--am-shadow-card)] transition mx-auto">
                  <SmoothImage
                    src={normalizeImgUrl(u.avatarUrl, '140y140')}
                    alt={u.nickname}
                    thumbSize={160}
                    wrapperClassName="w-full h-full rounded-full"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <p className="text-xs font-medium text-[var(--am-text-secondary)] group-hover:text-[var(--am-text-primary)] truncate">
                  {u.nickname}
                </p>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
