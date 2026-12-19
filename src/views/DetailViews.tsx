import { Download, Heart, MessageSquare, Play, Share2 } from 'lucide-react'
import { normalizeImgUrl, type Album, type DjRadio, type Song } from '../api/netease'
import type { CommentTarget } from '../components/CommentDrawer'
import { ExpandableDescription } from '../components/ExpandableDescription'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import { openCopyMenu } from '../store/contextMenuStore'
import type { ActiveAlbumState, ActivePodcastState, RenderSongListFn } from './types'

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
          <ExpandableDescription
            title={album.name}
            text={album.description}
            hideWhenEmpty
            className="mt-2 max-w-2xl block"
          />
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
            {window.electronAPI?.downloadFile && (
              <button
                onClick={() => onDownloadAll(activeAlbum.songs)}
                disabled={activeAlbum.songs.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> 下载全部
              </button>
            )}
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
