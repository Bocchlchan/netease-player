import { Play, Share2, Shuffle, UserCheck, UserPlus } from 'lucide-react'
import { normalizeImgUrl, type Artist, type Song } from '../api/netease'
import { AlbumGrid, ArtistGrid, MvGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import { openCopyMenu } from '../store/contextMenuStore'
import type { ActiveArtistState, RenderSongListFn } from './types'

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
