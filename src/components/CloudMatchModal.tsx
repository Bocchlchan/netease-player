import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Link2, Loader2, Search, X } from 'lucide-react'
import {
  DESKTOP_DOWNLOAD_URL,
  getSongArtists,
  getSongCover,
  isSearchRiskControlCode,
  matchCloudSong,
  searchMulti,
  type Song,
} from '../api/netease'
import { parseNeteaseSongId } from '../core/cloudMatch'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothImage } from './SmoothImage'

interface CloudMatchModalProps {
  song: Song | null
  userId?: number
  onClose: () => void
  onRequireLogin: () => void
  onMatched: () => void
}

function getInitialQuery(song: Song): string {
  const artist = getSongArtists(song)
  return artist && artist !== '未知艺术家' ? `${song.name} ${artist}`.trim() : song.name.trim()
}

function CloudMatchModalContent({
  song,
  userId,
  closing,
  onClose,
  onRequireLogin,
  onMatched,
}: {
  song: Song
  userId?: number
  closing: boolean
  onClose: () => void
  onRequireLogin: () => void
  onMatched: () => void
}) {
  const initialQuery = getInitialQuery(song)
  const [query, setQuery] = useState(initialQuery)
  const [manualInput, setManualInput] = useState('')
  const [results, setResults] = useState<Song[]>([])
  const [searching, setSearching] = useState(Boolean(initialQuery))
  const [matchingId, setMatchingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [errorRiskControl, setErrorRiskControl] = useState(false)
  const isWeb = typeof window !== 'undefined' && !window.electronAPI
  const searchSeqRef = useRef(0)

  const runSearch = useCallback(async (keyword: string) => {
    const q = keyword.trim()
    if (!q) {
      setResults([])
      setError(null)
      setErrorRiskControl(false)
      setSearching(false)
      return
    }
    const seq = ++searchSeqRef.current
    setSearching(true)
    setError(null)
    setErrorRiskControl(false)
    try {
      const res = await searchMulti(q, 1, 20, 0)
      if (seq !== searchSeqRef.current) return
      setResults(res.songs)
      if (res.songs.length === 0) {
        setErrorRiskControl(isSearchRiskControlCode(res.errorCode))
        setError(res.errorMessage || '未找到匹配的官方歌曲，可尝试缩短关键词或直接粘贴歌曲 ID/链接')
      }
    } catch (err) {
      if (seq !== searchSeqRef.current) return
      setResults([])
      setErrorRiskControl(false)
      setError(err instanceof Error ? err.message : '搜索歌曲失败')
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false)
      }
    }
  }, [])

  useEffect(() => {
    if (!initialQuery) return
    const seq = ++searchSeqRef.current
    let cancelled = false
    void searchMulti(initialQuery, 1, 20, 0)
      .then((res) => {
        if (cancelled || seq !== searchSeqRef.current) return
        setResults(res.songs)
        if (res.songs.length === 0) {
          setErrorRiskControl(isSearchRiskControlCode(res.errorCode))
          setError(res.errorMessage || '未找到匹配的官方歌曲，可尝试缩短关键词或直接粘贴歌曲 ID/链接')
        }
      })
      .catch((err) => {
        if (cancelled || seq !== searchSeqRef.current) return
        setResults([])
        setErrorRiskControl(false)
        setError(err instanceof Error ? err.message : '搜索歌曲失败')
      })
      .finally(() => {
        if (!cancelled && seq === searchSeqRef.current) {
          setSearching(false)
        }
      })
    return () => {
      cancelled = true
      searchSeqRef.current += 1
    }
  }, [initialQuery])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && matchingId === null) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [matchingId, onClose])

  const applyMatch = async (targetId: number, targetLabel?: string) => {
    if (!userId) {
      onRequireLogin()
      return
    }
    if (matchingId !== null) return
    if (targetId === song.id) {
      showToastMessage('目标歌曲 ID 与当前云盘歌曲相同')
      return
    }
    setMatchingId(targetId)
    setError(null)
    try {
      await matchCloudSong(userId, song.id, targetId)
      showToastMessage(
        targetLabel
          ? `已将《${song.name}》关联至《${targetLabel}》`
          : `已将《${song.name}》关联至歌曲 ID ${targetId}`,
      )
      onMatched()
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : '匹配云盘歌曲失败'
      if (msg === 'NEED_LOGIN') {
        onRequireLogin()
        return
      }
      setError(msg)
    } finally {
      setMatchingId(null)
    }
  }

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = parseNeteaseSongId(manualInput)
    if (!parsed) {
      setError('请输入有效的网易云歌曲 ID 或歌曲链接（如 https://music.163.com/#/song?id=...）')
      return
    }
    void applyMatch(parsed)
  }

  return (
    <div
      onClick={() => {
        if (matchingId === null) onClose()
      }}
      className={`fixed inset-0 z-[80] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl rounded-2xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-5 flex flex-col max-h-[82vh] ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-[var(--am-text-primary)]">
              云盘歌曲信息匹配 / 纠错
            </h3>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5 truncate">
              当前：《{song.name}》 · {getSongArtists(song)}（ID: {song.id}）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={matchingId !== null}
            aria-label="关闭匹配弹窗"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleManualSubmit} className="flex items-center gap-2 mb-3">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="直接粘贴网易云歌曲 ID 或链接，如 music.163.com/#/song?id=..."
            className="flex-1 h-9 px-3 rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:border-[var(--am-accent)]"
          />
          <button
            type="submit"
            disabled={matchingId !== null || !manualInput.trim()}
            className="h-9 px-3.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center gap-1.5 shrink-0 am-press cursor-pointer disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>直接匹配</span>
          </button>
        </form>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch(query)
          }}
          className="flex items-center gap-2 mb-3"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[var(--am-text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索正版歌名 / 歌手"
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:border-[var(--am-accent)]"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="h-9 px-3.5 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] shrink-0 am-press cursor-pointer disabled:opacity-55"
          >
            搜索
          </button>
        </form>

        {error && (
          <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 mb-3 flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            {isWeb && errorRiskControl && (
              <a
                href={DESKTOP_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-[11px] font-medium hover:brightness-110 shrink-0 transition"
              >
                <Download className="w-3 h-3" />
                下载桌面端
              </a>
            )}
          </div>
        )}

        <div className="flex-1 min-h-[180px] overflow-y-auto divide-y divide-[var(--am-border-subtle)] pr-1 pt-3 pb-6 am-fade-y-tight">
          {searching ? (
            <div className="h-44 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在搜索正版曲库...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[var(--am-text-faint)]">
              输入关键词搜索正版歌曲，或在上方填入歌曲 ID
            </div>
          ) : (
            results.map((item) => {
              const cover = getSongCover(item, '80y80')
              const artists = getSongArtists(item)
              const albumName = item.al?.name ?? item.album?.name ?? ''
              const isBusy = matchingId === item.id
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 py-2.5 px-1.5 rounded-lg hover:bg-[var(--am-bg-surface-hover)] transition-colors"
                >
                  <SmoothImage
                    src={cover}
                    alt={item.name}
                    wrapperClassName="w-10 h-10 rounded-md ring-1 ring-[var(--am-border-subtle)] shrink-0"
                    className="w-full h-full object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                      {artists}
                      {albumName ? ` · ${albumName}` : ''}
                      <span className="text-[var(--am-text-faint)] tabular-nums"> · #{item.id}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={matchingId !== null}
                    onClick={() => void applyMatch(item.id, item.name)}
                    className="h-7 px-3 rounded-lg bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[var(--am-accent)] text-[var(--am-accent)] hover:text-[var(--am-accent-fg)] border border-[rgba(var(--am-accent-rgb),0.3)] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 am-press cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                    <span>{isBusy ? '匹配中' : '匹配'}</span>
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export function CloudMatchModal(props: CloudMatchModalProps) {
  const [cachedSong, setCachedSong] = useState(props.song)
  if (props.song && props.song !== cachedSong) setCachedSong(props.song)
  const { rendered, closing } = useAnimatedPresence(Boolean(props.song), 170)
  const activeSong = props.song ?? cachedSong
  if (!rendered || !activeSong) return null
  return (
    <CloudMatchModalContent
      key={activeSong.id}
      {...props}
      song={activeSong}
      closing={closing}
    />
  )
}
