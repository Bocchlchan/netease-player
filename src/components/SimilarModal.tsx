import { useEffect, useState } from 'react'
import { Play, Sparkles, X } from 'lucide-react'
import {
  getSimilarPlaylists,
  getSimilarSongs,
  getSongArtists,
  getSongCover,
  normalizeImgUrl,
  type PlaylistSummary,
  type Song,
} from '../api/netease'
import { SmoothHeight } from './SmoothHeight'
import { SmoothImage } from './SmoothImage'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'

export function SimilarModal({
  song,
  onClose,
  onPlaySong,
  onOpenPlaylist,
}: {
  song: Song | null
  onClose: () => void
  onPlaySong: (song: Song, queue: Song[]) => void
  onOpenPlaylist: (id: number) => void
}) {
  const [songs, setSongs] = useState<Song[]>([])
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [cachedSong, setCachedSong] = useState(song)
  if (song && song !== cachedSong) setCachedSong(song)
  const { rendered, closing } = useAnimatedPresence(Boolean(song), 170)
  const activeSong = song ?? cachedSong

  const songId = song?.id ?? null

  useEffect(() => {
    if (!songId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [songId, onClose])

  useEffect(() => {
    if (!songId) return
    let cancelled = false
    const startId = window.requestAnimationFrame(() => {
      if (!cancelled) setLoading(true)
    })
    void Promise.all([
      getSimilarSongs(songId).catch(() => [] as Song[]),
      getSimilarPlaylists(songId).catch(() => [] as PlaylistSummary[]),
    ]).then(([simiSongs, simiPlaylists]) => {
      if (cancelled) return
      window.cancelAnimationFrame(startId)
      setSongs(simiSongs)
      setPlaylists(simiPlaylists)
      setLoading(false)
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(startId)
    }
  }, [songId])

  if (!rendered || !activeSong) return null

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[540px] max-h-[78vh] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[var(--am-accent)] shrink-0" />
            <span className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
              与《{activeSong.name}》相似的推荐
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <SmoothHeight duration={260}>
          <div className="max-h-[calc(78vh-54px)] overflow-y-auto no-scrollbar px-5 pt-4 pb-7 space-y-6 am-fade-y-tight">
          {loading ? (
            <div className="py-12 text-center text-xs text-[var(--am-text-muted)]">正在寻找相似歌曲...</div>
          ) : (
            <>
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--am-text-muted)] uppercase tracking-wider">
                  相似歌曲
                </h3>
                {songs.length === 0 ? (
                  <p className="text-xs text-[var(--am-text-faint)] py-4">暂无相似歌曲</p>
                ) : (
                  <div className="space-y-1">
                    {songs.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => {
                          onPlaySong(s, songs)
                          onClose()
                        }}
                        className="group flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition"
                      >
                        <SmoothImage
                          src={getSongCover(s, '80y80')}
                          alt={s.name}
                          wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                          className="w-full h-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                            {s.name}
                          </div>
                          <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                            {getSongArtists(s)}
                          </div>
                        </div>
                        <Play className="w-4 h-4 text-[var(--am-accent)] opacity-0 group-hover:opacity-100 fill-current shrink-0 transition" />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {playlists.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[var(--am-text-muted)] uppercase tracking-wider">
                    包含这首歌的歌单
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          onClose()
                          onOpenPlaylist(pl.id)
                        }}
                        className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] text-left cursor-pointer transition"
                      >
                        <SmoothImage
                          src={normalizeImgUrl(pl.coverImgUrl ?? pl.picUrl, '100y100')}
                          alt={pl.name}
                          wrapperClassName="w-11 h-11 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                          className="w-full h-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[var(--am-text-primary)] line-clamp-2">
                            {pl.name}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
          </div>
        </SmoothHeight>
      </div>
    </div>
  )
}
