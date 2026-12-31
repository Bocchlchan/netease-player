import { Download, RotateCw, SearchX, ShieldAlert } from '../icons'
import {
  DESKTOP_DOWNLOAD_URL,
  isSearchRiskControlCode,
  normalizeImgUrl,
  type DjRadio,
  type Song,
} from '../api/netease'
import { AlbumGrid, ArtistGrid, MvGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import type { RenderSongListFn, SearchResultsState, SearchTab } from './types'

const SEARCH_TAB_LABELS: Record<SearchTab, string> = {
  1: '单曲',
  10: '专辑',
  100: '歌手',
  1000: '歌单',
  1004: 'MV',
  1006: '歌词',
  1009: '播客',
  1002: '用户',
}

function getTabItemCount(tab: SearchTab, results: SearchResultsState): number {
  switch (tab) {
    case 1:
      return results.songs.length
    case 10:
      return results.albums.length
    case 100:
      return results.artists.length
    case 1000:
      return results.playlists.length
    case 1004:
      return results.mvs.length
    case 1006:
      return results.lyricSongs.length
    case 1009:
      return results.djRadios.length
    case 1002:
      return results.users.length
  }
}

export function SearchView({
  searchTab,
  searchResults,
  onSelectTab,
  onRetry,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
  onOpenMv,
  onOpenPodcast,
  onOpenUserProfile,
  onPlaySong,
  renderSongList,
}: {
  searchTab: SearchTab
  searchResults: SearchResultsState
  onSelectTab: (tab: SearchTab) => void
  onRetry?: () => void
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenPlaylist: (id: number) => void
  onOpenMv: (mvId: number) => void
  onOpenPodcast: (radio: DjRadio) => void
  onOpenUserProfile: (uid: number) => void
  onPlaySong: (song: Song, queue: Song[]) => void
  renderSongList: RenderSongListFn
}) {
  const itemCount = getTabItemCount(searchTab, searchResults)
  const hasErrorNotice = Boolean(searchResults.errorMessage) && itemCount === 0
  const showEmptyNotice = !hasErrorNotice && itemCount === 0
  const isWeb = typeof window !== 'undefined' && !window.electronAPI
  const isRiskControl = isSearchRiskControlCode(searchResults.errorCode)
  const showDesktopDownload = isWeb && (isRiskControl || showEmptyNotice)
  const tabLabel = SEARCH_TAB_LABELS[searchTab]

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          搜索结果
        </h1>
        <SegmentedTabs<SearchTab>
          items={[
            { value: 1, label: '单曲' },
            { value: 10, label: '专辑' },
            { value: 100, label: '歌手' },
            { value: 1000, label: '歌单' },
            { value: 1004, label: 'MV' },
            { value: 1006, label: '歌词' },
            { value: 1009, label: '播客' },
            { value: 1002, label: '用户' },
          ]}
          value={searchTab}
          onChange={onSelectTab}
          ariaLabel="搜索结果分类"
        />
      </div>

      {hasErrorNotice || showEmptyNotice ? (
        <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] text-center space-y-3">
          <div
            className={`w-11 h-11 mx-auto rounded-full flex items-center justify-center ${
              hasErrorNotice
                ? 'bg-amber-500/12 text-amber-500'
                : 'bg-[var(--am-bg-surface)] text-[var(--am-text-muted)]'
            }`}
          >
            {hasErrorNotice ? <ShieldAlert className="w-5 h-5" /> : <SearchX className="w-5 h-5" />}
          </div>
          <h2 className="text-[15px] font-semibold text-[var(--am-text-primary)]">
            {hasErrorNotice
              ? isRiskControl && isWeb
                ? '网页版搜索触发网易云风控'
                : isRiskControl
                  ? '搜索触发网易云风控'
                  : '搜索请求受限'
              : `未找到相关${tabLabel}`}
          </h2>
          {hasErrorNotice && typeof searchResults.errorCode === 'number' && (
            <div>
              <span className="inline-block px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-400 text-[11px] font-mono tabular-nums">
                错误码 {searchResults.errorCode}
              </span>
            </div>
          )}
          <p className="text-[13px] leading-relaxed text-[var(--am-text-muted)]">
            {hasErrorNotice
              ? searchResults.errorMessage
              : isWeb
                ? '当前未获取到搜索结果。若登录后或搜索热门关键词也同样为空，可能是网页版服务器出口受到网易云风控或静默限制，建议下载桌面端直连使用，或在顶部搜索框尝试点选下拉联想。'
                : '可尝试更换关键词或切换其他分类。'}
          </p>
          {(showDesktopDownload || onRetry) && (
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
              {showDesktopDownload && (
                <a
                  href={DESKTOP_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--am-accent)] hover:brightness-110 text-[var(--am-accent-fg)] am-press cursor-pointer transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载桌面端（Windows）
                </a>
              )}
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-hover)] text-[var(--am-text-primary)] border border-[var(--am-border)] am-press cursor-pointer transition"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  重新尝试
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {searchResults.bestMatch &&
            (searchResults.bestMatch.artists.length > 0 ||
              searchResults.bestMatch.albums.length > 0 ||
              searchResults.bestMatch.playlists.length > 0) && (
              <div className="mb-5 flex flex-wrap gap-3">
                {searchResults.bestMatch.artists.slice(0, 1).map((a) => (
                  <button
                    key={`bm-ar-${a.id}`}
                    type="button"
                    onClick={() => onOpenArtist(a.id)}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] text-left cursor-pointer transition min-w-[200px]"
                  >
                    <SmoothImage
                      src={normalizeImgUrl(a.picUrl, '96y96')}
                      alt={a.name}
                      wrapperClassName="w-10 h-10 rounded-full ring-1 ring-[var(--am-border)] shrink-0"
                      className="w-full h-full object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-[10px] text-[var(--am-text-faint)]">最佳匹配 · 歌手</div>
                      <div className="text-[13px] font-semibold text-[var(--am-text-primary)] truncate">{a.name}</div>
                    </div>
                  </button>
                ))}
                {searchResults.bestMatch.albums.slice(0, 1).map((al) => (
                  <button
                    key={`bm-al-${al.id}`}
                    type="button"
                    onClick={() => onOpenAlbum(al.id)}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] text-left cursor-pointer transition min-w-[200px]"
                  >
                    <SmoothImage
                      src={normalizeImgUrl(al.picUrl, '96y96')}
                      alt={al.name}
                      wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                      className="w-full h-full object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-[10px] text-[var(--am-text-faint)]">最佳匹配 · 专辑</div>
                      <div className="text-[13px] font-semibold text-[var(--am-text-primary)] truncate">{al.name}</div>
                    </div>
                  </button>
                ))}
                {searchResults.bestMatch.playlists.slice(0, 1).map((pl) => (
                  <button
                    key={`bm-pl-${pl.id}`}
                    type="button"
                    onClick={() => onOpenPlaylist(pl.id)}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] text-left cursor-pointer transition min-w-[200px]"
                  >
                    <SmoothImage
                      src={normalizeImgUrl(pl.coverImgUrl, '96y96')}
                      alt={pl.name}
                      wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                      className="w-full h-full object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-[10px] text-[var(--am-text-faint)]">最佳匹配 · 歌单</div>
                      <div className="text-[13px] font-semibold text-[var(--am-text-primary)] truncate">{pl.name}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          {searchTab === 1 && renderSongList(searchResults.songs)}
          {searchTab === 10 && <AlbumGrid items={searchResults.albums} onSelect={onOpenAlbum} />}
          {searchTab === 100 && <ArtistGrid items={searchResults.artists} onSelect={onOpenArtist} />}
          {searchTab === 1000 && (
            <PlaylistGrid items={searchResults.playlists} onSelect={onOpenPlaylist} />
          )}
          {searchTab === 1004 && <MvGrid items={searchResults.mvs} onSelect={onOpenMv} />}
          {searchTab === 1006 && (
            <div className="space-y-3">
              {searchResults.lyricSongs.length === 0 ? (
                <p className="text-sm text-[var(--am-text-faint)] py-14 text-center">未找到匹配歌词</p>
              ) : (
                searchResults.lyricSongs.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => onPlaySong(s, searchResults.lyricSongs)}
                    className="p-4 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] hover:border-[var(--am-accent)]/40 cursor-pointer transition space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
                        {s.name}
                      </div>
                      <span className="text-xs text-[var(--am-text-muted)] shrink-0">
                        {(s.ar ?? s.artists ?? []).map((a) => a.name).join(' / ')}
                      </span>
                    </div>
                    {s.lyrics?.txt && (
                      <p className="text-xs text-[var(--am-text-muted)] whitespace-pre-line line-clamp-4 leading-relaxed">
                        {s.lyrics.txt}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
          {searchTab === 1009 && <RadioGrid items={searchResults.djRadios} onSelect={onOpenPodcast} />}
          {searchTab === 1002 && (
            searchResults.users.length === 0 ? (
              <p className="text-sm text-[var(--am-text-faint)] py-14 text-center">未找到匹配用户</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-5">
                {searchResults.users.map((u) => (
                  <button
                    key={u.userId}
                    type="button"
                    onClick={() => onOpenUserProfile(u.userId)}
                    className="group text-center cursor-pointer"
                  >
                    <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2 ring-1 ring-[var(--am-border)] group-hover:ring-[var(--am-accent)] transition mx-auto">
                      <SmoothImage
                        src={normalizeImgUrl(u.avatarUrl, '160y160')}
                        alt={u.nickname}
                        thumbSize={160}
                        wrapperClassName="w-full h-full rounded-full"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="text-xs font-medium text-[var(--am-text-primary)] truncate">
                      {u.nickname}
                    </div>
                    {u.signature && (
                      <div className="text-[11px] text-[var(--am-text-faint)] truncate mt-0.5">
                        {u.signature}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )
          )}
        </>
      )}
    </div>
  )
}
