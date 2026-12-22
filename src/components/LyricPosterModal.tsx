import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Image as ImageIcon, Languages, Sparkles, X } from 'lucide-react'
import { getSongArtists, getSongCover, type Song } from '../api/netease'
import {
  dataUrlToPngBlob,
  POSTER_THEMES,
  renderLyricPosterToDataUrl,
  type PosterThemeId,
} from '../core/lyricPoster'
import type { LyricLine } from '../core/lyricParser'
import { convertLyricText, useTraditionalConverter } from '../core/lyricScript'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { usePlayerStore } from '../store/playerStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { showToastMessage } from '../store/toastStore'

function buildInitialSelection(lyrics: LyricLine[], anchorIdx: number): number[] {
  if (lyrics.length === 0) return []
  const validAnchor = anchorIdx >= 0 && anchorIdx < lyrics.length ? anchorIdx : 0
  const indices: number[] = []
  for (let i = validAnchor; i < lyrics.length && indices.length < 3; i++) {
    if (lyrics[i]?.text.trim()) indices.push(i)
  }
  if (indices.length === 0 && lyrics[validAnchor]?.text.trim()) {
    indices.push(validAnchor)
  }
  return indices
}

export function LyricPosterModal({
  open,
  song,
  lyrics,
  initialLineIndex,
  onClose,
}: {
  open: boolean
  song: Song | null
  lyrics: LyricLine[]
  initialLineIndex: number
  onClose: () => void
}) {
  const [selectedIndices, setSelectedIndices] = useState<number[]>(() =>
    buildInitialSelection(lyrics, initialLineIndex),
  )
  const [theme, setTheme] = useState<PosterThemeId>('fluid')
  const [showTranslation, setShowTranslation] = useState(true)
  const [showCoverMeta, setShowCoverMeta] = useState(true)
  const [previewUrl, setPreviewUrl] = useState<string>('')
  const [rendering, setRendering] = useState(false)
  const [copied, setCopied] = useState(false)
  const traditionalLyrics = usePlayerStore((s) => s.traditionalLyrics)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const tradConverter = useTraditionalConverter(traditionalLyrics)

  const songId = song?.id ?? 0
  const resetKey = open ? `${songId}:${initialLineIndex}:${lyrics.length}` : ''
  const [prevResetKey, setPrevResetKey] = useState(resetKey)
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey)
    if (open) {
      setSelectedIndices(buildInitialSelection(lyrics, initialLineIndex))
      setCopied(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const selectedLines = useMemo(() => {
    return [...selectedIndices]
      .sort((a, b) => a - b)
      .map((idx) => lyrics[idx])
      .filter((item): item is LyricLine => Boolean(item && item.text.trim()))
      .map((item) => ({
        text: convertLyricText(item.text, traditionalLyrics, tradConverter),
        translation: item.translation
          ? convertLyricText(item.translation, traditionalLyrics, tradConverter)
          : undefined,
      }))
  }, [selectedIndices, lyrics, traditionalLyrics, tradConverter])

  const hasAnyTranslation = useMemo(
    () => lyrics.some((l) => Boolean(l.translation)),
    [lyrics],
  )

  useEffect(() => {
    if (!open || !song) return
    let cancelled = false
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return
      setRendering(true)
      void renderLyricPosterToDataUrl({
        songName: formatDisplaySongName(song.name, autoUncensorLyricEnabled),
        artistsText: getSongArtists(song),
        albumName: song.al?.name ?? song.album?.name ?? '',
        coverUrl: getSongCover(song, '400y400'),
        lines: selectedLines,
        theme,
        showTranslation: hasAnyTranslation && showTranslation,
        showCoverMeta,
      })
        .then((res) => {
          if (!cancelled) setPreviewUrl(res.dataUrl)
        })
        .catch(() => {
          if (!cancelled) setPreviewUrl('')
        })
        .finally(() => {
          if (!cancelled) setRendering(false)
        })
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
    }
  }, [open, song, selectedLines, theme, showTranslation, hasAnyTranslation, showCoverMeta, autoUncensorLyricEnabled])

  const [cachedSong, setCachedSong] = useState(song)
  if (song && song !== cachedSong) setCachedSong(song)
  const { rendered, closing } = useAnimatedPresence(Boolean(open && song), 170)
  const activeSong = song ?? cachedSong
  if (!rendered || !activeSong) return null

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((item) => item !== idx)
      if (prev.length >= 6) {
        showToastMessage('单张卡片最多选择 6 句歌词')
        return prev
      }
      return [...prev, idx]
    })
  }

  const handleCopyImage = async () => {
    if (!previewUrl) return
    try {
      const blob = dataUrlToPngBlob(previewUrl)
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('当前环境不支持写入图片剪贴板')
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
      showToastMessage('已复制歌词海报图片到剪贴板')
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '复制图片失败，请尝试保存 PNG')
    }
  }

  const handleSaveImage = async () => {
    if (!previewUrl) return
    const displayName = formatDisplaySongName(activeSong.name, autoUncensorLyricEnabled)
    const safeName = `${displayName}-${getSongArtists(activeSong)}-歌词卡片.png`.replace(/[\\/:*?"<>|]/g, '_')
    if (window.electronAPI?.saveImageFile) {
      const res = await window.electronAPI.saveImageFile(previewUrl, safeName)
      if (res.ok) {
        showToastMessage('已保存歌词海报图片')
      } else if (res.error) {
        showToastMessage(res.error)
      }
      return
    }
    const a = document.createElement('a')
    a.href = previewUrl
    a.download = safeName
    a.click()
    showToastMessage('正在导出歌词海报图片')
  }

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[820px] max-h-[86vh] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="w-4 h-4 text-[var(--am-accent)] shrink-0" />
            <span className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
              歌词分享卡片 · 《{formatDisplaySongName(activeSong.name, autoUncensorLyricEnabled)}》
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

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_310px] overflow-hidden">
          <div className="bg-[var(--am-bg-main)]/70 border-b md:border-b-0 md:border-r border-[var(--am-border-subtle)] p-5 overflow-y-auto no-scrollbar flex items-center justify-center">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="歌词分享卡片预览"
                className={`max-w-full max-h-[66vh] rounded-2xl shadow-[var(--am-shadow-popover)] ring-1 ring-[var(--am-border)] transition-opacity duration-200 ${
                  rendering ? 'opacity-75' : 'opacity-100'
                }`}
              />
            ) : (
              <div className="py-20 text-xs text-[var(--am-text-muted)]">正在生成卡片预览...</div>
            )}
          </div>

          <div className="flex flex-col min-h-0 p-4 gap-4 overflow-hidden">
            <div className="space-y-2 shrink-0">
              <div className="text-[11px] font-semibold text-[var(--am-text-muted)] uppercase tracking-wider">
                卡片风格
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {POSTER_THEMES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.desc}
                    onClick={() => setTheme(item.id)}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-medium am-press cursor-pointer transition ${
                      theme === item.id
                        ? 'bg-[rgba(var(--am-accent-rgb),0.14)] border-[rgba(var(--am-accent-rgb),0.36)] text-[var(--am-accent)]'
                        : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCoverMeta((v) => !v)}
                  className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition ${
                    showCoverMeta
                      ? 'bg-[rgba(var(--am-accent-rgb),0.14)] border-[rgba(var(--am-accent-rgb),0.3)] text-[var(--am-accent)]'
                      : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-muted)]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>顶部封面</span>
                </button>
                {hasAnyTranslation && (
                  <button
                    type="button"
                    onClick={() => setShowTranslation((v) => !v)}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition ${
                      showTranslation
                        ? 'bg-[rgba(var(--am-accent-rgb),0.14)] border-[rgba(var(--am-accent-rgb),0.3)] text-[var(--am-accent)]'
                        : 'bg-[var(--am-bg-surface)] border-[var(--am-border-subtle)] text-[var(--am-text-muted)]'
                    }`}
                  >
                    <Languages className="w-3 h-3" />
                    <span>附带译文</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--am-text-muted)]">
                <span className="font-semibold uppercase tracking-wider">
                  选择歌词 ({selectedIndices.length}/6)
                </span>
                <div className="flex items-center gap-2">
                  {lyrics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIndices(buildInitialSelection(lyrics, initialLineIndex))}
                      className="hover:text-[var(--am-text-primary)] cursor-pointer"
                    >
                      定位当前
                    </button>
                  )}
                  {selectedIndices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIndices([])}
                      className="hover:text-[var(--am-text-primary)] cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1 pr-1 pt-3 pb-6 am-fade-y-tight">
                {lyrics.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--am-text-faint)]">
                    暂无歌词，将直接生成纯音乐专辑封面卡片
                  </div>
                ) : (
                  lyrics.map((line, idx) => {
                    if (!line.text.trim()) return null
                    const active = selectedIndices.includes(idx)
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        type="button"
                        onClick={() => toggleIndex(idx)}
                        className={`w-full px-2.5 py-2 rounded-lg text-left border transition cursor-pointer ${
                          active
                            ? 'bg-[rgba(var(--am-accent-rgb),0.13)] border-[rgba(var(--am-accent-rgb),0.32)] text-[var(--am-text-primary)]'
                            : 'bg-[var(--am-bg-surface)] border-transparent hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)]'
                        }`}
                      >
                        <div className="text-xs font-medium leading-snug">
                          {convertLyricText(line.text, traditionalLyrics, tradConverter)}
                        </div>
                        {line.translation && (
                          <div className="text-[11px] text-[var(--am-text-muted)] mt-0.5 line-clamp-1">
                            {convertLyricText(line.translation, traditionalLyrics, tradConverter)}
                          </div>
                        )}
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--am-border-subtle)] shrink-0">
              <button
                type="button"
                disabled={!previewUrl || rendering}
                onClick={() => void handleCopyImage()}
                className="h-9 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-primary)] inline-flex items-center justify-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '已复制' : '复制图片'}</span>
              </button>
              <button
                type="button"
                disabled={!previewUrl || rendering}
                onClick={() => void handleSaveImage()}
                className="h-9 rounded-xl bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center justify-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>保存 PNG</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
