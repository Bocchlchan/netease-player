import { Play, Radio } from 'lucide-react'
import { type Album, type Artist, type DjRadio, type Song } from '../api/netease'
import { AlbumGrid, ArtistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { RecordTab, RenderSongListFn } from './types'

export function DailyRecommendView({
  songs,
  onPlayAll,
  renderSongList,
}: {
  songs: Song[]
  onPlayAll: () => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            每日推荐
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">根据你的音乐口味每日更新</p>
        </div>
        {songs.length > 0 && (
          <button
            onClick={onPlayAll}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" /> 播放全部
          </button>
        )}
      </div>
      {renderSongList(songs)}
    </div>
  )
}

export function PersonalFmView({
  songs,
  onRefreshFm,
  onTrashFm,
  renderSongList,
}: {
  songs: Song[]
  onRefreshFm: () => void
  onTrashFm?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            私人 FM
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">
            专属你的个性化电台 · 悬停歌曲可点击不喜欢移入垃圾桶
          </p>
        </div>
        <button
          onClick={onRefreshFm}
          className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
        >
          <Radio className="w-3.5 h-3.5" /> 换一批 FM
        </button>
      </div>
      {renderSongList(songs, undefined, undefined, { onTrashFm })}
    </div>
  )
}

export function CloudMusicView({
  songs,
  onDeleteCloud,
  renderSongList,
}: {
  songs: Song[]
  onDeleteCloud?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)] mb-6">
        音乐云盘 ({songs.length})
      </h1>
      {songs.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-16 text-center">云盘暂无歌曲</p>
      ) : (
        renderSongList(songs, undefined, undefined, { onDeleteCloud })
      )}
    </div>
  )
}

export function RecordView({
  recordType,
  recentSongs,
  recentPlayTimeMap,
  recordSongs,
  onSelectTab,
  renderSongList,
}: {
  recordType: RecordTab
  recentSongs: Song[]
  recentPlayTimeMap: Record<number, number>
  recordSongs: Song[]
  onSelectTab: (tab: RecordTab) => void
  renderSongList: RenderSongListFn
}) {
  const activeSongs = recordType === 'recent' ? recentSongs : recordSongs
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          {recordType === 'recent' ? '最近播放' : '听歌排行'}
        </h1>
        <SegmentedTabs<RecordTab>
          items={[
            { value: 'recent', label: '最近播放' },
            { value: 1, label: '最近一周' },
            { value: 0, label: '所有时间' },
          ]}
          value={recordType}
          onChange={onSelectTab}
          ariaLabel="播放记录范围"
        />
      </div>
      {activeSongs.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-16 text-center">
          暂无播放记录，去播放几首歌吧
        </p>
      ) : recordType === 'recent' ? (
        renderSongList(recentSongs, undefined, recentPlayTimeMap)
      ) : (
        renderSongList(recordSongs)
      )}
    </div>
  )
}

export function PodcastsView({
  subRadios,
  hotRadios,
  onOpenPodcast,
}: {
  subRadios: DjRadio[]
  hotRadios: DjRadio[]
  onOpenPodcast: (radio: DjRadio) => void
}) {
  return (
    <div className="space-y-9 w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
        我的播客
      </h1>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          订阅的播客 ({subRadios.length})
        </h2>
        {subRadios.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-10 text-center rounded-xl border border-dashed border-[var(--am-border)]">
            暂无订阅的播客
          </p>
        ) : (
          <RadioGrid items={subRadios} onSelect={onOpenPodcast} />
        )}
      </section>

      {hotRadios.length > 0 && (
        <section>
          <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">热门播客</h2>
          <RadioGrid items={hotRadios} onSelect={onOpenPodcast} />
        </section>
      )}
    </div>
  )
}

export function SublistView({
  subAlbums,
  subArtists,
  onOpenAlbum,
  onOpenArtist,
}: {
  subAlbums: Album[]
  subArtists: Artist[]
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
}) {
  return (
    <div className="space-y-9 w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
        我的收藏
      </h1>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          收藏的专辑 ({subAlbums.length})
        </h2>
        <AlbumGrid items={subAlbums} onSelect={onOpenAlbum} />
      </section>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          收藏的歌手 ({subArtists.length})
        </h2>
        <ArtistGrid items={subArtists} onSelect={onOpenArtist} />
      </section>
    </div>
  )
}
