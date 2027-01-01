import { useEffect, useRef, useState } from 'react'
import { Clock, Disc3, Download, Flame, ListMusic, Mic2, Music2, Search, Trash2, User, X } from '../icons'
import {
  DESKTOP_DOWNLOAD_URL,
  getSearchHotDetail,
  getSearchSuggest,
  getSongArtists,
  isSearchRiskControlCode,
  type HotSearchItem,
  type SearchSuggestResult,
  type Song,
} from '../api/netease'

import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothHeight } from './SmoothHeight'

const SEARCH_HISTORY_KEY = 'netease_player_search_history'

function loadHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 12)
    }
  } catch {
  }
  return []
}

function saveHistory(list: string[]) {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 12)))
  } catch {
  }
}

export function SearchBox({
  value,
  onChange,
  onSubmitKeyword,
  onPlaySong,
  onOpenArtist,
  onOpenAlbum,
  onOpenPlaylist,
  onOpenRecognize,
}: {
  value: string
  onChange: (value: string) => void
  onSubmitKeyword: (keyword: string) => void
  onPlaySong?: (song: Song) => void
  onOpenArtist?: (id: number) => void
  onOpenAlbum?: (id: number) => void
  onOpenPlaylist?: (id: number) => void
  onOpenRecognize?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<string[]>(() => loadHistory())
  const [hotList, setHotList] = useState<HotSearchItem[]>([])
  const [suggestState, setSuggestState] = useState<{
    query: string
    data: SearchSuggestResult
  } | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const hotLoadedRef = useRef(false)
  const showResults = open && Boolean(value.trim() || history.length > 0 || hotList.length > 0)
  const resultsMenu = useAnimatedPresence(showResults, 150)

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const handlePointer = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', handlePointer, true)
    return () => window.removeEventListener('pointerdown', handlePointer, true)
  }, [open])

  useEffect(() => {
    if (!open || hotLoadedRef.current) return
    hotLoadedRef.current = true
    void getSearchHotDetail()
      .then((items) => setHotList(items.slice(0, 10)))
      .catch(() => {})
  }, [open])

  useEffect(() => {
    if (!open) return
    const q = value.trim()
    if (!q) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void getSearchSuggest(q)
        .then((res) => {
          if (!cancelled) setSuggestState({ query: q, data: res })
        })
        .catch(() => {})
    }, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, value])

  const commitSearch = (kw: string) => {
    const trimmed = kw.trim()
    if (!trimmed) return
    const nextHistory = [trimmed, ...history.filter((h) => h !== trimmed)].slice(0, 12)
    setHistory(nextHistory)
    saveHistory(nextHistory)
    onChange(trimmed)
    setOpen(false)
    onSubmitKeyword(trimmed)
  }

  const removeHistoryItem = (kw: string) => {
    const next = history.filter((h) => h !== kw)
    setHistory(next)
    saveHistory(next)
  }

  const clearHistory = () => {
    setHistory([])
    saveHistory([])
  }

  const trimmedQuery = value.trim()
  const suggest = suggestState && suggestState.query === trimmedQuery ? suggestState.data : null
  const isWeb = typeof window !== 'undefined' && !window.electronAPI
  const suggestRiskControl = isSearchRiskControlCode(suggest?.errorCode)

  const hasSuggestContent =
    trimmedQuery.length > 0 &&
    suggest &&
    (suggest.songs.length > 0 ||
      suggest.artists.length > 0 ||
      suggest.albums.length > 0 ||
      suggest.playlists.length > 0)

  return (
    <div
      ref={wrapRef}
      className="am-search-box relative"
      data-open={open}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
          inputRef.current?.blur()
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        title="搜索"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="am-search-toggle w-7 h-7 items-center justify-center rounded-full bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
      >
        <Search className="w-3.5 h-3.5" />
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          commitSearch(value)
        }}
        className="am-search-form relative"
      >
        <Search className="w-3.5 h-3.5 text-[var(--am-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          aria-label="搜索"
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
          }}
          placeholder="搜索"
          className="w-full h-7 bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] rounded-full shadow-[inset_0_0_0_0.5px_var(--am-shell-rim)] focus:shadow-[inset_0_0_0_1.5px_rgba(var(--am-accent-rgb),0.72)] pl-8 pr-6 text-[12px] text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none transition select-text"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('')
              setSuggestState(null)
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full inline-flex items-center justify-center text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </form>

      {resultsMenu.rendered && (
        <div
          className={`am-search-results am-shell-sm absolute right-0 top-full mt-2 w-[320px] overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--am-bg-popover)] p-1.5 z-50 ${
            resultsMenu.closing ? 'am-popover-exit' : 'am-popover-enter'
          }`}
        >
          <SmoothHeight duration={220}>
          {onOpenRecognize && window.electronAPI?.encodeAudioFingerprint && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onOpenRecognize()
              }}
              className="w-full px-2.5 py-2 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-xs text-[var(--am-text-primary)] cursor-pointer transition"
            >
              <Mic2 className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />
              <span>听歌识曲</span>
            </button>
          )}
          {value.trim().length > 0 ? (
            <div className="py-0.5 space-y-0.5">
              <button
                type="button"
                onClick={() => commitSearch(value)}
                className="w-full px-2.5 py-2 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-xs text-[var(--am-accent)] font-medium text-left cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">搜索 “{value.trim()}” 的全部结果</span>
              </button>

              {hasSuggestContent && suggest ? (
                <>
                  {suggest.songs.length > 0 && (
                    <div className="pt-1.5 mt-1 border-t border-[var(--am-border-subtle)] space-y-0.5">
                      <div className="px-2.5 pb-1 text-[10px] font-semibold text-[var(--am-text-faint)] uppercase tracking-wider">
                        单曲
                      </div>
                      {suggest.songs.slice(0, 5).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setOpen(false)
                            if (onPlaySong) onPlaySong(s)
                            else commitSearch(s.name)
                          }}
                          className="w-full px-2.5 py-1.5 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-left text-xs text-[var(--am-text-primary)] cursor-pointer"
                        >
                          <Music2 className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
                          <span className="truncate flex-1">{s.name}</span>
                          <span className="text-[11px] text-[var(--am-text-faint)] truncate max-w-[96px]">
                            {getSongArtists(s)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggest.artists.length > 0 && (
                    <div className="pt-1.5 mt-1 border-t border-[var(--am-border-subtle)] space-y-0.5">
                      <div className="px-2.5 pb-1 text-[10px] font-semibold text-[var(--am-text-faint)] uppercase tracking-wider">
                        歌手
                      </div>
                      {suggest.artists.slice(0, 3).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setOpen(false)
                            if (onOpenArtist) onOpenArtist(a.id)
                            else commitSearch(a.name)
                          }}
                          className="w-full px-2.5 py-1.5 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-left text-xs text-[var(--am-text-primary)] cursor-pointer"
                        >
                          <User className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
                          <span className="truncate">{a.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggest.albums.length > 0 && (
                    <div className="pt-1.5 mt-1 border-t border-[var(--am-border-subtle)] space-y-0.5">
                      <div className="px-2.5 pb-1 text-[10px] font-semibold text-[var(--am-text-faint)] uppercase tracking-wider">
                        专辑
                      </div>
                      {suggest.albums.slice(0, 3).map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => {
                            setOpen(false)
                            if (onOpenAlbum) onOpenAlbum(al.id)
                            else commitSearch(al.name)
                          }}
                          className="w-full px-2.5 py-1.5 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-left text-xs text-[var(--am-text-primary)] cursor-pointer"
                        >
                          <Disc3 className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
                          <span className="truncate">{al.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggest.playlists.length > 0 && (
                    <div className="pt-1.5 mt-1 border-t border-[var(--am-border-subtle)] space-y-0.5">
                      <div className="px-2.5 pb-1 text-[10px] font-semibold text-[var(--am-text-faint)] uppercase tracking-wider">
                        歌单
                      </div>
                      {suggest.playlists.slice(0, 3).map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            setOpen(false)
                            if (onOpenPlaylist) onOpenPlaylist(pl.id)
                            else commitSearch(pl.name)
                          }}
                          className="w-full px-2.5 py-1.5 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2 text-left text-xs text-[var(--am-text-primary)] cursor-pointer"
                        >
                          <ListMusic className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
                          <span className="truncate">{pl.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : suggest?.errorMessage ? (
                <div className="am-item bg-amber-500/10 px-3 py-2.5 space-y-2 text-[11px] leading-relaxed text-[var(--am-text-muted)]">
                  <p>
                    {isWeb && suggestRiskControl
                      ? `网页版搜索触发网易云风控（${suggest.errorCode}），建议下载桌面端直连使用。`
                      : suggest.errorMessage}
                  </p>
                  {isWeb && suggestRiskControl && (
                    <a
                      href={DESKTOP_DOWNLOAD_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-medium hover:brightness-110 transition"
                    >
                      <Download className="w-3 h-3" />
                      下载桌面端（Windows）
                    </a>
                  )}
                </div>
              ) : null}
            </div>
          ) : (
            <div>
              {history.length > 0 && (
                <div className="px-2.5 py-2 border-b border-[var(--am-border-subtle)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[var(--am-text-muted)] inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> 搜索历史
                    </span>
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="text-[11px] text-[var(--am-text-faint)] hover:text-[var(--am-text-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> 清空
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {history.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--am-bg-surface)] text-[11px] text-[var(--am-text-secondary)]"
                      >
                        <button
                          type="button"
                          onClick={() => commitSearch(item)}
                          className="hover:text-[var(--am-text-primary)] cursor-pointer max-w-[140px] truncate"
                        >
                          {item}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeHistoryItem(item)}
                          className="text-[var(--am-text-faint)] hover:text-rose-500 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {hotList.length > 0 && (
                <div className="pt-2 space-y-0.5">
                  <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--am-text-muted)] inline-flex items-center gap-1">
                    <Flame className="w-3 h-3 text-[var(--am-accent)]" /> 热搜榜
                  </div>
                  {hotList.map((item, idx) => (
                    <button
                      key={item.searchWord}
                      type="button"
                      onClick={() => commitSearch(item.searchWord)}
                      className="w-full px-2.5 py-1.5 am-item hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 text-left cursor-pointer transition"
                    >
                      <span
                        className={`w-4 text-xs font-bold tabular-nums text-center shrink-0 ${
                          idx < 3 ? 'text-[var(--am-accent)]' : 'text-[var(--am-text-faint)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[var(--am-text-primary)] truncate">
                          {item.searchWord}
                        </div>
                        {item.content && (
                          <div className="text-[10px] text-[var(--am-text-faint)] truncate">
                            {item.content}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          </SmoothHeight>
        </div>
      )}
    </div>
  )
}
