import { normalizeImgUrl, type DjRadio, type Song } from '../api/netease'
import { AlbumGrid, ArtistGrid, MvGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import type { RenderSongListFn, SearchResultsState, SearchTab } from './types'

export function SearchView({
  searchTab,
  searchResults,
  onSelectTab,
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
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenPlaylist: (id: number) => void
  onOpenMv: (mvId: number) => void
  onOpenPodcast: (radio: DjRadio) => void
  onOpenUserProfile: (uid: number) => void
  onPlaySong: (song: Song, queue: Song[]) => void
  renderSongList: RenderSongListFn
}) {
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
      )}
    </div>
  )
}
