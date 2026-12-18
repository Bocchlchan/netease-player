import { useState } from 'react'
import { CalendarHeart, MessageSquare, Play, RefreshCw, ThumbsUp } from 'lucide-react'
import {
  getSongArtists,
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
import { AlbumGrid, ArtistGrid, MvGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import { showToastMessage } from '../store/toastStore'
import type { FeaturedTab, RenderSongListFn } from './types'

export function DiscoverNewView({
  playlists,
  isLoggedIn,
  refreshingDiscover,
  onNavigateDaily,
  onRefreshDiscover,
  onOpenPlaylist,
}: {
  playlists: PlaylistSummary[]
  isLoggedIn: boolean
  refreshingDiscover: boolean
  onNavigateDaily: () => void
  onRefreshDiscover: () => void
  onOpenPlaylist: (id: number) => void
}) {
  const heroPlaylists = playlists.slice(0, 2)
  const gridPlaylists = playlists.slice(2)

  return (
    <div className="space-y-8 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[30px] font-semibold tracking-[-0.02em] leading-tight text-[var(--am-text-primary)]">
          推荐
        </h1>
        <div className="flex items-center gap-2">
          {isLoggedIn && (
            <button
              onClick={onNavigateDaily}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] text-xs font-semibold text-[var(--am-accent)] am-press cursor-pointer"
            >
              <CalendarHeart className="w-3.5 h-3.5" />
              每日推荐
            </button>
          )}
          <button
            onClick={onRefreshDiscover}
            disabled={refreshingDiscover}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] disabled:opacity-50 text-xs font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingDiscover ? 'animate-spin' : ''}`} />
            {refreshingDiscover ? '刷新中...' : '换一批'}
          </button>
        </div>
      </div>

      {heroPlaylists.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {heroPlaylists.map((pl, i) => {
            const rawHero = pl.picUrl ?? pl.coverImgUrl
            const heroCover = normalizeImgUrl(rawHero, '200y200')
            const heroBackdrop = normalizeImgUrl(rawHero, '100y100')
            return (
              <div
                key={pl.id}
                onClick={() => onOpenPlaylist(pl.id)}
                className="relative rounded-2xl overflow-hidden bg-[var(--am-hero-bg)] border border-[var(--am-border)] p-4 sm:p-5 flex items-center gap-5 cursor-pointer group hover:border-[var(--am-accent)]/40 transition"
              >
                {heroBackdrop && (
                  <div
                    className="absolute inset-0 bg-cover bg-center scale-125 blur-2xl pointer-events-none"
                    style={{
                      backgroundImage: `url(${heroBackdrop})`,
                      opacity: 'var(--am-hero-img-opacity)',
                    }}
                  />
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ backgroundImage: 'var(--am-hero-card-scrim)' }}
                />
                <SmoothImage
                  src={heroCover}
                  alt={pl.name}
                  priority="high"
                  wrapperClassName="relative z-10 w-28 h-28 sm:w-32 sm:h-32 rounded-xl shadow-[var(--am-shadow-card)] ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between self-stretch py-0.5">
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--am-accent)] mb-1">
                      {i === 0 ? '编辑精选' : '本周热门'}
                    </div>
                    <div className="text-[16px] sm:text-[17px] font-semibold text-[var(--am-text-primary)] tracking-[-0.01em] leading-snug line-clamp-2">
                      {pl.name}
                    </div>
                    <p className="text-xs text-[var(--am-text-muted)] truncate mt-1">
                      {pl.creator?.nickname ?? '网易云精选歌单'}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-secondary)] group-hover:text-[var(--am-text-primary)] transition">
                      <span className="w-7 h-7 rounded-full bg-[var(--am-accent)] inline-flex items-center justify-center shadow-sm">
                        <Play className="w-3 h-3 text-[var(--am-accent-fg)] fill-current ml-0.5" />
                      </span>
                      立即收听
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </section>
      )}

      <section>
        <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--am-text-primary)] mb-4">
          精选歌单
        </h2>
        <PlaylistGrid items={gridPlaylists} onSelect={onOpenPlaylist} />
      </section>
    </div>
  )
}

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
                className={`px-3 py-1 rounded-lg text-xs font-medium am-press cursor-pointer transition ${
                  squareCat === cat
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.3)]'
                    : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border border-[var(--am-border-subtle)] hover:text-[var(--am-text-primary)]'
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
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition ${
                    artistArea === opt.value
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)]'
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
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition ${
                    artistType === opt.value
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)]'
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
    <div className="w-full space-y-6">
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

      {tab === 'feed' && (
        <div className="space-y-4 max-w-3xl">
          {events.length === 0 ? (
            <p className="text-sm text-[var(--am-text-faint)] py-14 text-center rounded-xl border border-dashed border-[var(--am-border)]">
              暂无关注动态
            </p>
          ) : (
            events.map((ev) => {
              let parsed: {
                msg?: string
                song?: Song
                album?: Album
                playlist?: PlaylistSummary
              } = {}
              try {
                parsed = JSON.parse(ev.json) as typeof parsed
              } catch {
              }
              const threadId = ev.info?.threadId
              const isLiked = threadId
                ? (likedOverrides[threadId]?.liked ?? Boolean(ev.info?.liked))
                : false
              const likeCount = threadId
                ? (likedOverrides[threadId]?.count ?? (ev.info?.likedCount ?? 0))
                : 0
              const dt = new Date(ev.eventTime)
              const timeText = `${dt.getMonth() + 1}月${dt.getDate()}日 ${String(
                dt.getHours(),
              ).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`

              return (
                <article
                  key={ev.id}
                  className="p-4 rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile?.(ev.user.userId)}
                      className="shrink-0 cursor-pointer"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(ev.user.avatarUrl, '80y80')}
                        alt={ev.user.nickname}
                        wrapperClassName="w-10 h-10 rounded-full ring-1 ring-[var(--am-border)]"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(ev.user.userId)}
                        className="text-sm font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate block"
                      >
                        {ev.user.nickname}
                      </button>
                      <div className="text-[11px] text-[var(--am-text-faint)]">{timeText}</div>
                    </div>
                  </div>

                  {parsed.msg && (
                    <p className="text-[13px] text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-wrap select-text">
                      {parsed.msg}
                    </p>
                  )}

                  {parsed.song && (
                    <button
                      type="button"
                      onClick={() => onPlaySong?.(parsed.song!)}
                      className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(
                          parsed.song.al?.picUrl ?? parsed.song.album?.picUrl,
                          '100y100',
                        )}
                        alt={parsed.song.name}
                        wrapperClassName="w-11 h-11 rounded-lg shrink-0"
                        className="w-full h-full object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                          {parsed.song.name}
                        </div>
                        <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                          {getSongArtists(parsed.song)}
                        </div>
                      </div>
                      <Play className="w-4 h-4 text-[var(--am-accent)] fill-current shrink-0" />
                    </button>
                  )}

                  {parsed.album && (
                    <button
                      type="button"
                      onClick={() => onOpenAlbum?.(parsed.album!.id)}
                      className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(parsed.album.picUrl, '100y100')}
                        alt={parsed.album.name}
                        wrapperClassName="w-11 h-11 rounded-lg shrink-0"
                        className="w-full h-full object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                          专辑 · {parsed.album.name}
                        </div>
                        <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                          {parsed.album.artist?.name ?? ''}
                        </div>
                      </div>
                    </button>
                  )}

                  {parsed.playlist && (
                    <button
                      type="button"
                      onClick={() => onOpenPlaylist?.(parsed.playlist!.id)}
                      className="w-full p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] flex items-center gap-3 text-left cursor-pointer transition"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(
                          parsed.playlist.coverImgUrl ?? parsed.playlist.picUrl,
                          '100y100',
                        )}
                        alt={parsed.playlist.name}
                        wrapperClassName="w-11 h-11 rounded-lg shrink-0"
                        className="w-full h-full object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                          歌单 · {parsed.playlist.name}
                        </div>
                      </div>
                    </button>
                  )}

                  {ev.pics && ev.pics.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 max-w-md">
                      {ev.pics.slice(0, 6).map((pic, idx) => (
                        <SmoothImage
                          key={idx}
                          src={normalizeImgUrl(pic.squareUrl ?? pic.originUrl, '240y240')}
                          alt=""
                          wrapperClassName="aspect-square rounded-lg overflow-hidden ring-1 ring-[var(--am-border-subtle)]"
                          className="w-full h-full object-cover"
                        />
                      ))}
                    </div>
                  )}

                  {threadId && (
                    <div className="pt-1 flex items-center gap-4 text-xs text-[var(--am-text-muted)]">
                      <button
                        type="button"
                        onClick={() => void handleLikeEvent(ev)}
                        className={`inline-flex items-center gap-1 cursor-pointer transition ${
                          isLiked ? 'text-[var(--am-accent)] font-medium' : 'hover:text-[var(--am-text-primary)]'
                        }`}
                      >
                        <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                        <span className="tabular-nums">{likeCount > 0 ? likeCount : '赞'}</span>
                      </button>
                      {onOpenComments && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenComments({
                              type: 'event',
                              id: threadId,
                              title: `${ev.user.nickname} 的动态`,
                              subtitle: parsed.msg?.slice(0, 30),
                            })
                          }
                          className="inline-flex items-center gap-1 hover:text-[var(--am-text-primary)] cursor-pointer transition"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span className="tabular-nums">
                            {ev.info?.commentCount ? ev.info.commentCount : '评论'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              )
            })
          )}
        </div>
      )}

      {tab === 'artists' &&
        (subArtists.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-8 text-center rounded-xl border border-dashed border-[var(--am-border)]">
            暂无关注的歌手
          </p>
        ) : (
          <ArtistGrid items={subArtists} onSelect={onOpenArtist} />
        ))}

      {tab === 'users' &&
        (follows.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-8 text-center rounded-xl border border-dashed border-[var(--am-border)]">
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
                <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2 ring-1 ring-[var(--am-border)] group-hover:ring-[var(--am-accent)] transition mx-auto">
                  <SmoothImage
                    src={normalizeImgUrl(u.avatarUrl, '140y140')}
                    alt={u.nickname}
                    thumbSize={160}
                    wrapperClassName="w-full h-full rounded-full"
                    className="w-full h-full object-cover"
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
  )
}
