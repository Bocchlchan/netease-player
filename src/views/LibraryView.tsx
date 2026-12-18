import { History, Play, Radio, Shuffle, Sparkles, Upload } from 'lucide-react'
import {
  FM_MODES,
  type Album,
  type Artist,
  type DjRadio,
  type PersonalFmModeId,
  type Song,
  type UserProfile,
} from '../api/netease'
import { ListeningReportPanel } from '../components/ListeningReportPanel'
import { AlbumGrid, ArtistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { RecordTab, RenderSongListFn } from './types'

const SHORT_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

function formatHistoryDatePill(raw: string): string {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return raw
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const wd = Number.isNaN(d.getTime()) ? '' : ` ${SHORT_WEEKDAYS[d.getDay()]}`
  return `${Number(m[2])}/${Number(m[3])}${wd}`
}

export function DailyRecommendView({
  songs,
  historyDates,
  selectedDate,
  loadingHistory = false,
  onSelectDate,
  onPlayAll,
  onShufflePlay,
  renderSongList,
}: {
  songs: Song[]
  historyDates: string[]
  selectedDate: string | null
  loadingHistory?: boolean
  onSelectDate: (date: string | null) => void
  onPlayAll: () => void
  onShufflePlay?: () => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
              {selectedDate ? '历史日推' : '每日推荐'}
            </h1>
            {selectedDate && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.14)] text-xs font-medium text-[var(--am-accent)] tabular-nums">
                <History className="w-3 h-3" />
                <span>{selectedDate}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">
            {selectedDate ? '重温往日为你挑选的专属歌单' : '根据你的音乐口味每日更新'}
          </p>
        </div>
        {songs.length > 0 && (
          <div className="flex items-center gap-2.5">
            {onShufflePlay && (
              <button
                type="button"
                onClick={onShufflePlay}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-[var(--am-accent)]" /> 随机播放
              </button>
            )}
            <button
              type="button"
              onClick={onPlayAll}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> 播放全部
            </button>
          </div>
        )}
      </div>

      {historyDates.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 px-3 -mx-3 am-fade-x">
          <button
            type="button"
            onClick={() => onSelectDate(null)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border am-press cursor-pointer transition ${
              selectedDate === null
                ? 'bg-[var(--am-accent)] border-transparent text-[var(--am-accent-fg)]'
                : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)]'
            }`}
          >
            今日推荐
          </button>
          {historyDates.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onSelectDate(d)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap tabular-nums border am-press cursor-pointer transition ${
                selectedDate === d
                  ? 'bg-[var(--am-accent)] border-transparent text-[var(--am-accent-fg)]'
                  : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)]'
              }`}
            >
              {formatHistoryDatePill(d)}
            </button>
          ))}
        </div>
      )}

      {loadingHistory ? (
        <div className="py-16 text-center text-xs text-[var(--am-text-muted)]">
          正在加载 {selectedDate} 历史日推...
        </div>
      ) : songs.length === 0 ? (
        <div className="py-16 text-center text-sm text-[var(--am-text-faint)]">
          {selectedDate ? `${selectedDate} 暂无可用历史推荐曲目` : '暂无每日推荐曲目'}
        </div>
      ) : (
        renderSongList(songs)
      )}
    </div>
  )
}

export function PersonalFmView({
  songs,
  fmMode,
  fmLoading = false,
  onSelectMode,
  onRefreshFm,
  onPlayAll,
  onTrashFm,
  renderSongList,
}: {
  songs: Song[]
  fmMode: PersonalFmModeId
  fmLoading?: boolean
  onSelectMode: (mode: PersonalFmModeId) => void
  onRefreshFm: () => void
  onPlayAll?: () => void
  onTrashFm?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  const activeOption = FM_MODES.find((item) => item.id === fmMode) ?? FM_MODES[0]
  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
              私人漫游
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.14)] text-xs font-medium text-[var(--am-accent)]">
              <Sparkles className="w-3 h-3" />
              <span>{activeOption.label}</span>
            </span>
          </div>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">
            {activeOption.desc} · 播放到末尾将自动续播下一组 · 悬停歌曲可不喜欢移入垃圾桶
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {onPlayAll && songs.length > 0 && (
            <button
              type="button"
              onClick={onPlayAll}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current text-[var(--am-accent)]" /> 播放队列
            </button>
          )}
          <button
            type="button"
            disabled={fmLoading}
            onClick={onRefreshFm}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer disabled:opacity-60"
          >
            <Radio className="w-3.5 h-3.5" /> {fmLoading ? '切换中...' : '换一批漫游'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FM_MODES.map((opt) => (
          <button
            key={opt.id}
            type="button"
            title={opt.desc}
            onClick={() => onSelectMode(opt.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border am-press cursor-pointer transition ${
              fmMode === opt.id
                ? 'bg-[var(--am-accent)] border-transparent text-[var(--am-accent-fg)]'
                : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {fmLoading && songs.length === 0 ? (
        <div className="py-16 text-center text-xs text-[var(--am-text-muted)]">
          正在为你切换「{activeOption.label}」漫游歌单...
        </div>
      ) : (
        renderSongList(songs, undefined, undefined, { onTrashFm })
      )}
    </div>
  )
}

function formatCloudCapacityValue(bytes: number): string {
  const TB = 1024 ** 4
  const GB = 1024 ** 3
  const MB = 1024 ** 2
  if (bytes >= TB) return `${(bytes / TB).toFixed(1)}TB`
  if (bytes >= GB * 0.1) return `${(bytes / GB).toFixed(1)}G`
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)}M`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)}KB`
  return `${Math.max(0, Math.round(bytes))}B`
}

export function CloudMusicView({
  songs,
  totalCount,
  usedBytes = 0,
  maxBytes = 0,
  addTimeBySongId,
  uploading = false,
  onUploadCloud,
  onDeleteCloud,
  onMatchCloud,
  renderSongList,
}: {
  songs: Song[]
  totalCount?: number
  usedBytes?: number
  maxBytes?: number
  addTimeBySongId?: Record<number, number>
  uploading?: boolean
  onUploadCloud?: () => void
  onDeleteCloud?: (song: Song) => void
  onMatchCloud?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  const displayCount = totalCount && totalCount > songs.length ? totalCount : songs.length
  const usedPercent =
    maxBytes > 0
      ? Math.max(usedBytes > 0 ? 0.6 : 0, Math.min(100, (usedBytes / maxBytes) * 100))
      : 0

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          音乐云盘 ({displayCount})
        </h1>
        {onUploadCloud && (
          <button
            type="button"
            disabled={uploading}
            onClick={onUploadCloud}
            className="h-9 px-4 rounded-xl bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-55"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? '上传中...' : '上传本地音频'}</span>
          </button>
        )}
      </div>
      {maxBytes > 0 && (
        <div className="mb-6 flex items-center gap-3.5 text-xs text-[var(--am-text-muted)]">
          <span className="shrink-0">网盘容量</span>
          <div className="w-56 sm:w-72 h-1.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--am-accent)] transition-[width] duration-300"
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <span className="tabular-nums whitespace-nowrap">
            {formatCloudCapacityValue(usedBytes)}/{formatCloudCapacityValue(maxBytes)}
          </span>
        </div>
      )}
      {songs.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-16 text-center">云盘暂无歌曲</p>
      ) : (
        renderSongList(songs, undefined, addTimeBySongId, {
          onDeleteCloud,
          onMatchCloud,
          timeColumnLabel: '上传时间',
          showFullDate: true,
        })
      )}
    </div>
  )
}

export function RecordView({
  recordType,
  user,
  recentSongs,
  recentPlayTimeMap,
  recordSongs,
  onSelectTab,
  onRequireLogin,
  onPlaySongs,
  onOpenArtist,
  renderSongList,
}: {
  recordType: RecordTab
  user: UserProfile | null
  recentSongs: Song[]
  recentPlayTimeMap: Record<number, number>
  recordSongs: Song[]
  onSelectTab: (tab: RecordTab) => void
  onRequireLogin: () => void
  onPlaySongs: (song: Song, queue: Song[]) => void
  onOpenArtist: (artistId: number) => void
  renderSongList: RenderSongListFn
}) {
  const activeSongs = recordType === 'recent' ? recentSongs : recordSongs
  const heading =
    recordType === 'recent' ? '最近播放' : recordType === 'report' ? '黑胶时光机' : '听歌排行'
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          {heading}
        </h1>
        <SegmentedTabs<RecordTab>
          items={[
            { value: 'recent', label: '最近播放' },
            { value: 1, label: '最近一周' },
            { value: 0, label: '所有时间' },
            { value: 'report', label: '黑胶时光机' },
          ]}
          value={recordType}
          onChange={onSelectTab}
          ariaLabel="播放记录范围"
        />
      </div>
      {recordType === 'report' ? (
        <ListeningReportPanel
          user={user}
          onRequireLogin={onRequireLogin}
          onPlaySongs={onPlaySongs}
          onOpenArtist={onOpenArtist}
        />
      ) : activeSongs.length === 0 ? (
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
