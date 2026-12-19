import { useMemo, useState } from 'react'
import {
  CheckSquare,
  CopyCheck,
  Download,
  FileDown,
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
  X,
} from 'lucide-react'
import {
  getSongArtists,
  getSongDurationMs,
  normalizeImgUrl,
  type PlaylistDetail,
  type Song,
} from '../api/netease'
import {
  findDuplicateSongs,
  formatPlaylistExport,
  type PlaylistExportFormat,
} from '../core/playlistTools'
import { showToastMessage } from '../store/toastStore'
import type { CommentTarget } from '../components/CommentDrawer'
import { ExpandableDescription } from '../components/ExpandableDescription'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import type { RenderSongListFn } from './types'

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
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [showDuplicatesPanel, setShowDuplicatesPanel] = useState(false)

  const duplicateGroups = useMemo(
    () => findDuplicateSongs(activePlaylist.tracks),
    [activePlaylist.tracks],
  )
  const removableTitleDuplicates = useMemo(() => {
    const seen = new Set<number>()
    const list: Song[] = []
    for (const group of duplicateGroups) {
      for (const dup of group.duplicates) {
        if (dup.song.id !== group.original.id && !seen.has(dup.song.id)) {
          seen.add(dup.song.id)
          list.push(dup.song)
        }
      }
    }
    return list
  }, [duplicateGroups])
  const hasSameIdDuplicates = useMemo(
    () => duplicateGroups.some((g) => g.reason === 'id'),
    [duplicateGroups],
  )

  const handleExportPlaylist = async (format: PlaylistExportFormat) => {
    setShowExportMenu(false)
    const content = formatPlaylistExport(activePlaylist.name, activePlaylist.tracks, format)
    const safeName = activePlaylist.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'playlist'
    if (window.electronAPI?.saveTextFile) {
      const res = await window.electronAPI.saveTextFile(content, `${safeName}.${format}`, format)
      if (res.ok) {
        showToastMessage(`已导出歌单为 ${format.toUpperCase()}`)
      } else if (res.error) {
        showToastMessage(res.error)
      }
      return
    }
    try {
      const mime = format === 'json' ? 'application/json' : 'text/plain;charset=utf-8'
      const blob = new Blob([content], { type: mime })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${safeName}.${format}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      showToastMessage(`已导出歌单为 ${format.toUpperCase()}`)
    } catch {
      showToastMessage('导出失败')
    }
  }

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
          <ExpandableDescription
            title={activePlaylist.name}
            text={activePlaylist.description}
            className="mt-2 max-w-2xl"
          />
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
            {window.electronAPI?.downloadFile && (
              <button
                onClick={() => onDownloadAll(displayedTracks)}
                disabled={displayedTracks.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> 下载全部
              </button>
            )}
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

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <button
              type="button"
              disabled={activePlaylist.tracks.length === 0}
              onClick={() => setShowExportMenu((v) => !v)}
              className="h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium am-press cursor-pointer border bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border)] hover:text-[var(--am-text-primary)] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>导出</span>
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-1.5 z-30 w-28 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] shadow-xl p-1 am-popover-enter">
                {(['txt', 'json', 'm3u'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => void handleExportPlaylist(fmt)}
                    className="w-full h-8 px-2.5 rounded-lg text-left text-xs font-medium text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
                  >
                    导出为 {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={activePlaylist.tracks.length === 0}
            onClick={() => setShowDuplicatesPanel((v) => !v)}
            className={`h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium am-press cursor-pointer border transition disabled:opacity-50 ${
              showDuplicatesPanel
                ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-[rgba(var(--am-accent-rgb),0.3)]'
                : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border)] hover:text-[var(--am-text-primary)]'
            }`}
          >
            <CopyCheck className="w-3.5 h-3.5" />
            <span>查重{duplicateGroups.length > 0 ? ` (${duplicateGroups.length})` : ''}</span>
          </button>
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

      {showDuplicatesPanel && (
        <div className="mb-3 p-3.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--am-text-primary)]">
              {duplicateGroups.length > 0
                ? `发现 ${duplicateGroups.length} 组疑似重复歌曲`
                : '当前歌单未发现重复歌曲'}
            </span>
            <div className="flex items-center gap-2">
              {isOwnedPlaylist && removableTitleDuplicates.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveSongsFromPlaylist(activePlaylist.id, removableTitleDuplicates)
                  }}
                  className="h-7 px-2.5 rounded-md bg-rose-500/15 text-rose-500 font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>移除同名多余版本 ({removableTitleDuplicates.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowDuplicatesPanel(false)}
                aria-label="关闭查重面板"
                className="text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {hasSameIdDuplicates && (
            <p className="text-[11px] text-[var(--am-text-muted)]">
              提示：相同歌曲 ID 的重复项受网易云接口限制，删除时会一并移除所有同 ID 项，因此不会一键自动删除。
            </p>
          )}
          {duplicateGroups.length > 0 && (
            <div className="rounded-lg bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
              <div className="max-h-44 overflow-y-auto divide-y divide-[var(--am-border-subtle)] pt-3 pb-6 am-fade-y-tight">
              {duplicateGroups.map((group) => (
                <div
                  key={group.key}
                  className="px-3 py-2 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-[var(--am-text-primary)]">
                      {group.original.name}
                    </span>
                    <span className="text-[var(--am-text-muted)]">
                      {' '}
                      · {getSongArtists(group.original)}
                    </span>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--am-bg-surface)] text-[10px] text-[var(--am-text-muted)]">
                      {group.reason === 'id' ? '相同 ID' : '同名同歌手'}
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--am-text-secondary)]">
                      重复 {group.duplicates.length} 首
                    </span>
                  </div>
                </div>
              ))}
              </div>
            </div>
          )}
        </div>
      )}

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
            {window.electronAPI?.downloadFile && (
              <button
                type="button"
                disabled={selectedSongs.length === 0}
                onClick={() => onDownloadAll(selectedSongs)}
                className="h-7 px-2.5 rounded-md bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-primary)] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3 h-3" /> 下载选中
              </button>
            )}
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
