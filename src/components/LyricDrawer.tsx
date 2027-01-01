import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Flame, History, Image as ImageIcon, Languages, MessageSquare, Minus, Plus, Search, Sparkles } from '../icons'
import {
  getCachedSongListenMemory,
  getSongArtistList,
  getSongCover,
  getSongDurationMs,
  getSongListenMemory,
  type SongMemoryStats,
} from '../api/netease'
import { formatAudioInfo } from '../core/audioInfo'
import { getLiveAudioPlaybackTime, notifyAudioClockSeek } from '../core/audioReactive'
import { findActiveLyricIndex, isWordSyncedLyrics, normalizeLyricSpaces } from '../core/lyricParser'
import { convertLyricText, convertLyricWords, useTraditionalConverter } from '../core/lyricScript'
import { needsLyricTranslation } from '../core/lyricTranslator'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { copyTextWithToast, openActionMenu, openCopyMenu } from '../store/contextMenuStore'
import { useLyricFxStore, type LyricFxMode } from '../store/lyricFxStore'
import { usePlayerStore } from '../store/playerStore'
import { AudioSpectrum } from './AudioSpectrum'
import { FluidBackground } from './FluidBackground'
import { LyricCoverStage } from './LyricCoverStage'
import { LyricPsychedelicCanvas } from './LyricPsychedelicCanvas'
import { MarqueeText } from './MarqueeText'

const LYRIC_DISTANCE_CLASSES = [
  'blur-none opacity-100 scale-[1]',
  'blur-[0.8px] opacity-52 scale-[0.84]',
  'blur-[1.6px] opacity-30 scale-[0.80]',
  'blur-[2.4px] opacity-15 scale-[0.77]',
  'blur-none opacity-[0.045] scale-[0.75]',
  'blur-none opacity-0 scale-[0.73] pointer-events-none',
] as const

interface LyricLayoutCache {
  vpH: number
  listH: number
  activeCenter: number | null
}

function computeLyricScrollBounds(layout: LyricLayoutCache) {
  const introShift = Math.min(44, layout.vpH * 0.08)
  let baseY: number
  if (layout.listH <= layout.vpH * 0.72) {
    baseY = (layout.vpH - layout.listH) * 0.5 + (layout.activeCenter === null ? introShift : 0)
  } else if (layout.activeCenter !== null) {
    baseY = layout.vpH * 0.5 - layout.activeCenter
  } else {
    baseY = layout.vpH * 0.58
  }
  const minY = Math.min((layout.vpH - layout.listH) * 0.5, layout.vpH * 0.5 - layout.listH)
  const maxY = Math.max((layout.vpH - layout.listH) * 0.5 + introShift, layout.vpH * 0.62)
  return { baseY, minY, maxY }
}

interface LyricDrawerProps {
  open: boolean
  userId?: number
  onClose: () => void
  onOpenArtist: (artistId: number) => void
  onOpenAlbum: (albumId: number) => void
  onOpenComments?: () => void
  onOpenSimilar?: () => void
  onOpenMemory?: () => void
  onOpenPoster?: (initialLineIndex: number) => void
}

function formatChorusClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function LyricDrawer({
  open,
  userId,
  onClose,
  onOpenArtist,
  onOpenAlbum,
  onOpenComments,
  onOpenSimilar,
  onOpenMemory,
  onOpenPoster,
}: LyricDrawerProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const lyrics = usePlayerStore((s) => s.lyrics)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isLoadingUrl = usePlayerStore((s) => s.isLoadingUrl)
  const audioInfo = usePlayerStore((s) => s.audioInfo)
  const songChorus = usePlayerStore((s) => s.songChorus)
  const showTranslation = usePlayerStore((s) => s.showTranslation)
  const showRomaji = usePlayerStore((s) => s.showRomaji)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const traditionalLyrics = usePlayerStore((s) => s.traditionalLyrics)
  const tradConverter = useTraditionalConverter(traditionalLyrics)
  const lyricOffsetSec = usePlayerStore((s) => s.lyricOffsetSec)
  const showSpectrum = usePlayerStore((s) => s.showSpectrum)
  const showLyricAudioBadge = usePlayerStore((s) => s.showLyricAudioBadge)
  const showLyricMemoryBadge = usePlayerStore((s) => s.showLyricMemoryBadge)
  const lyricFxMode = useLyricFxStore((s) => s.mode)
  const isScrapingLyric = usePlayerStore((s) => s.isScrapingLyric)
  const isTranslatingLyric = usePlayerStore((s) => s.isTranslatingLyric)
  const scrapedLyricSource = usePlayerStore((s) => s.scrapedLyricSource)
  const bingTranslated = usePlayerStore((s) => s.bingTranslated)
  const setShowTranslation = usePlayerStore((s) => s.setShowTranslation)
  const setShowRomaji = usePlayerStore((s) => s.setShowRomaji)
  const adjustLyricOffset = usePlayerStore((s) => s.adjustLyricOffset)
  const resetLyricOffset = usePlayerStore((s) => s.resetLyricOffset)
  const scrapeCurrentSongLyrics = usePlayerStore((s) => s.scrapeCurrentSongLyrics)
  const translateCurrentSongLyrics = usePlayerStore((s) => s.translateCurrentSongLyrics)
  const seekManually = usePlayerStore((s) => s.seekManually)
  const hasTranslation = lyrics.some((l) => Boolean(l.translation))
  const hasRomaji = lyrics.some((l) => Boolean(l.romaji))
  const canTranslateWithBing = !hasTranslation && needsLyricTranslation(lyrics)

  const displaySongName = currentSong
    ? formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)
    : ''
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [fxFailedMode, setFxFailedMode] = useState<LyricFxMode | null>(null)
  if (fxFailedMode && fxFailedMode !== lyricFxMode) setFxFailedMode(null)
  const [memoryBadge, setMemoryBadge] = useState<{
    key: string
    stats: SongMemoryStats | null
  }>({ key: '', stats: null })
  const [browsingLyrics, setBrowsingLyrics] = useState(false)
  const [scrapeRevealDone, setScrapeRevealDone] = useState(false)
  const [transRevealDone, setTransRevealDone] = useState(false)
  const [emptyStage, setEmptyStage] = useState<{
    visible: boolean
    mode: 'scraping' | 'empty'
  }>({
    visible: false,
    mode: 'empty',
  })
  const [activeIdx, setActiveIdx] = useState(() => {
    const st = usePlayerStore.getState()
    return findActiveLyricIndex(st.lyrics, getLiveAudioPlaybackTime(st.currentTime) + st.lyricOffsetSec)
  })

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const activeLineRef = useRef<HTMLDivElement | null>(null)
  const wordSpanRefs = useRef<Array<HTMLSpanElement | null>>([])
  const wordProgressCacheRef = useRef<number[]>([])
  const emptyVisibleRef = useRef(false)
  const emptySongIdRef = useRef<number | null>(null)
  const lyricsRef = useRef(lyrics)
  const lyricOffsetSecRef = useRef(lyricOffsetSec)
  const activeIdxRef = useRef(activeIdx)
  const browsingLyricsRef = useRef(false)
  const currentYRef = useRef(0)
  const velocityYRef = useRef(0)
  const manualOffsetRef = useRef(0)
  const lastWheelTimeRef = useRef(0)
  const browsingTimerRef = useRef(0)
  const snapNextFrameRef = useRef(true)
  const layoutCacheRef = useRef<LyricLayoutCache>({ vpH: 0, listH: 0, activeCenter: null })

  useLayoutEffect(() => {
    lyricsRef.current = lyrics
    lyricOffsetSecRef.current = lyricOffsetSec
    activeIdxRef.current = activeIdx
  }, [lyrics, lyricOffsetSec, activeIdx])

  const memoryKey = open && showLyricMemoryBadge && userId && currentSong && currentSong.id > 0
    ? `${userId}:${currentSong.id}`
    : ''
  const lyricMemory = memoryKey && memoryBadge.key === memoryKey ? memoryBadge.stats : null

  useEffect(() => {
    if (!memoryKey || !userId || !currentSong || currentSong.id <= 0) return
    let cancelled = false
    const songId = currentSong.id
    const cached = getCachedSongListenMemory(songId, userId)
    if (cached) {
      queueMicrotask(() => {
        if (!cancelled) setMemoryBadge({ key: memoryKey, stats: cached })
      })
      return () => {
        cancelled = true
      }
    }
    void getSongListenMemory(songId, {
      userId,
      songDurationMs: getSongDurationMs(currentSong),
    })
      .then((stats) => {
        if (!cancelled) setMemoryBadge({ key: memoryKey, stats })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [memoryKey, userId, currentSong])

  const measureLayout = useCallback(() => {
    const viewport = viewportRef.current
    const list = listRef.current
    if (!viewport || !list) return
    const line = activeLineRef.current
    layoutCacheRef.current = {
      vpH: viewport.clientHeight,
      listH: list.clientHeight,
      activeCenter: line ? line.offsetTop + line.clientHeight * 0.5 : null,
    }
  }, [])

  const syncActiveWords = useCallback((adjTime: number, force = false) => {
    const idx = activeIdxRef.current
    const activeLine = idx >= 0 ? lyricsRef.current[idx] : undefined
    const words = activeLine?.words
    if (!words || words.length === 0) return
    for (let wi = 0; wi < words.length; wi++) {
      const span = wordSpanRefs.current[wi]
      if (!span) continue
      const w = words[wi]
      const pct = Math.max(0, Math.min(1, (adjTime - w.start) / w.duration))
      const prev = wordProgressCacheRef.current[wi] ?? -1
      if (
        force ||
        (pct === 0 && prev !== 0) ||
        (pct === 1 && prev !== 1) ||
        Math.abs(pct - prev) >= 0.0012
      ) {
        wordProgressCacheRef.current[wi] = pct
        span.style.setProperty('--am-wp', pct.toFixed(4))
      }
    }
  }, [])

  useEffect(() => {
    if (!mounted || !scrapedLyricSource || lyrics.length === 0) {
      const id = window.requestAnimationFrame(() => setScrapeRevealDone(false))
      return () => window.cancelAnimationFrame(id)
    }
    const timer = window.setTimeout(() => {
      setScrapeRevealDone(true)
    }, 900)
    return () => window.clearTimeout(timer)
  }, [mounted, scrapedLyricSource, lyrics.length, currentSong?.id])

  useEffect(() => {
    if (!mounted || !bingTranslated || lyrics.length === 0) {
      const id = window.requestAnimationFrame(() => setTransRevealDone(false))
      return () => window.cancelAnimationFrame(id)
    }
    const timer = window.setTimeout(() => {
      setTransRevealDone(true)
    }, 700)
    return () => window.clearTimeout(timer)
  }, [mounted, bingTranslated, currentSong?.id, lyrics.length])

  useEffect(() => {
    emptyVisibleRef.current = emptyStage.visible
  }, [emptyStage.visible])

  useEffect(() => {
    if (!mounted || !currentSong) {
      emptySongIdRef.current = null
      return
    }
    const songChanged = emptySongIdRef.current !== currentSong.id
    emptySongIdRef.current = currentSong.id

    if (lyrics.length > 0 || isLoadingUrl) {
      const id = window.requestAnimationFrame(() => {
        setEmptyStage((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      })
      return () => window.cancelAnimationFrame(id)
    }

    if (isScrapingLyric) {
      if (!songChanged && emptyVisibleRef.current) {
        const id = window.requestAnimationFrame(() => {
          setEmptyStage({ visible: true, mode: 'scraping' })
        })
        return () => window.cancelAnimationFrame(id)
      }
      const hideId = window.requestAnimationFrame(() => {
        setEmptyStage((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      })
      const timer = window.setTimeout(() => {
        setEmptyStage({ visible: true, mode: 'scraping' })
      }, 240)
      return () => {
        window.cancelAnimationFrame(hideId)
        window.clearTimeout(timer)
      }
    }

    const id = window.requestAnimationFrame(() => {
      setEmptyStage({ visible: true, mode: 'empty' })
    })
    return () => window.cancelAnimationFrame(id)
  }, [mounted, currentSong, lyrics.length, isLoadingUrl, isScrapingLyric])

  useEffect(() => {
    if (open) {
      const mountId = window.requestAnimationFrame(() => {
        setFxFailedMode(null)
        setMounted(true)
        window.requestAnimationFrame(() => setVisible(true))
      })
      return () => window.cancelAnimationFrame(mountId)
    }

    const hideId = window.requestAnimationFrame(() => {
      setVisible(false)
      browsingLyricsRef.current = false
      setBrowsingLyrics(false)
    })
    if (browsingTimerRef.current) {
      window.clearTimeout(browsingTimerRef.current)
      browsingTimerRef.current = 0
    }
    const timer = window.setTimeout(() => {
      setMounted(false)
    }, 320)
    return () => {
      window.cancelAnimationFrame(hideId)
      window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    currentYRef.current = 0
    velocityYRef.current = 0
    manualOffsetRef.current = 0
    snapNextFrameRef.current = true
    browsingLyricsRef.current = false
    wordProgressCacheRef.current = []
    const id = window.requestAnimationFrame(() => setBrowsingLyrics(false))
    if (browsingTimerRef.current) {
      window.clearTimeout(browsingTimerRef.current)
      browsingTimerRef.current = 0
    }
    return () => window.cancelAnimationFrame(id)
  }, [currentSong?.id, open])

  useEffect(() => {
    return () => {
      if (browsingTimerRef.current) {
        window.clearTimeout(browsingTimerRef.current)
        browsingTimerRef.current = 0
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useLayoutEffect(() => {
    if (!mounted) return
    const activeLine = activeIdx >= 0 ? lyrics[activeIdx] : undefined
    wordSpanRefs.current.length = activeLine?.words?.length ?? 0
    wordProgressCacheRef.current = []
    if (lyrics.length === 0) {
      layoutCacheRef.current = { vpH: 0, listH: 0, activeCenter: null }
      return
    }
    measureLayout()
    const st = usePlayerStore.getState()
    const adjTime = getLiveAudioPlaybackTime(st.currentTime) + st.lyricOffsetSec
    syncActiveWords(adjTime, true)
  }, [mounted, visible, activeIdx, lyrics, currentSong?.id, showTranslation, showRomaji, lyricOffsetSec, measureLayout, syncActiveWords])

  useEffect(() => {
    if (!mounted || !lyrics.length) return
    const viewport = viewportRef.current
    const list = listRef.current
    if (!viewport || !list || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      measureLayout()
    })
    observer.observe(viewport)
    observer.observe(list)
    window.addEventListener('ctunes-font-change', measureLayout)
    return () => {
      window.removeEventListener('ctunes-font-change', measureLayout)
      observer.disconnect()
    }
  }, [mounted, currentSong?.id, lyrics.length, measureLayout])

  useEffect(() => {
    if (!mounted) return
    const syncIndexFromStore = () => {
      const st = usePlayerStore.getState()
      const live = getLiveAudioPlaybackTime(st.currentTime)
      const nextIdx = findActiveLyricIndex(st.lyrics, live + st.lyricOffsetSec)
      if (nextIdx !== activeIdxRef.current) {
        activeIdxRef.current = nextIdx
        wordProgressCacheRef.current = []
        setActiveIdx(nextIdx)
      } else {
        syncActiveWords(live + st.lyricOffsetSec, true)
      }
    }
    const rafSync = window.requestAnimationFrame(syncIndexFromStore)
    const unsub = usePlayerStore.subscribe((st, prev) => {
      if (
        st.lyrics !== prev.lyrics ||
        st.lyricOffsetSec !== prev.lyricOffsetSec ||
        st.trackEpoch !== prev.trackEpoch ||
        (!st.isPlaying && st.currentTime !== prev.currentTime)
      ) {
        const lyricsListReplaced =
          st.lyrics.length === 0 ||
          prev.lyrics.length === 0 ||
          st.lyrics.length !== prev.lyrics.length ||
          st.lyrics[0]?.text !== prev.lyrics[0]?.text
        if (st.trackEpoch !== prev.trackEpoch || lyricsListReplaced) {
          snapNextFrameRef.current = true
          currentYRef.current = 0
          velocityYRef.current = 0
          manualOffsetRef.current = 0
          wordProgressCacheRef.current = []
        }
        const live = getLiveAudioPlaybackTime(st.currentTime)
        const nextIdx = findActiveLyricIndex(st.lyrics, live + st.lyricOffsetSec)
        if (nextIdx !== activeIdxRef.current) {
          activeIdxRef.current = nextIdx
          wordProgressCacheRef.current = []
          setActiveIdx(nextIdx)
        } else {
          syncActiveWords(live + st.lyricOffsetSec, true)
        }
      }
    })
    return () => {
      window.cancelAnimationFrame(rafSync)
      unsub()
    }
  }, [mounted, syncActiveWords])

  useEffect(() => {
    if (!mounted) return

    let rafId = 0
    let lastTime = performance.now()
    let lastAppliedY = Number.NaN
    let lastListEl: HTMLDivElement | null = null
    let active = true

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const tick = (now: number) => {
      rafId = 0
      if (!active || document.hidden) return
      const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000))
      lastTime = now

      const st = usePlayerStore.getState()
      const liveTime = getLiveAudioPlaybackTime(st.currentTime, now)
      const adjTime = liveTime + lyricOffsetSecRef.current
      const nextIdx = findActiveLyricIndex(lyricsRef.current, adjTime)
      if (nextIdx !== activeIdxRef.current) {
        activeIdxRef.current = nextIdx
        wordProgressCacheRef.current = []
        setActiveIdx(nextIdx)
      } else {
        syncActiveWords(adjTime, false)
      }

      const list = listRef.current
      const layout = layoutCacheRef.current

      if (list && layout.vpH > 0 && st.lyrics === lyricsRef.current) {
        if (list !== lastListEl) {
          lastListEl = list
          lastAppliedY = Number.NaN
          snapNextFrameRef.current = true
        }

        const isBrowsing = now - lastWheelTimeRef.current <= 900
        if (!isBrowsing && manualOffsetRef.current !== 0) {
          manualOffsetRef.current *= Math.exp(-12 * dt)
          if (Math.abs(manualOffsetRef.current) < 0.4) manualOffsetRef.current = 0
        }

        const { baseY, minY, maxY } = computeLyricScrollBounds(layout)
        const targetY = Math.max(minY, Math.min(maxY, baseY + manualOffsetRef.current))

        if (snapNextFrameRef.current || Number.isNaN(lastAppliedY)) {
          currentYRef.current = targetY
          velocityYRef.current = 0
          snapNextFrameRef.current = false
        } else {
          const omega = isBrowsing ? 22 : 10.5
          const disp = currentYRef.current - targetY
          const vel = velocityYRef.current
          const exp = Math.exp(-omega * dt)
          const nextDisp = (disp + (vel + omega * disp) * dt) * exp
          const nextVel = (vel - omega * (vel + omega * disp) * dt) * exp
          if (Math.abs(nextDisp) < 0.04 && Math.abs(nextVel) < 0.4) {
            currentYRef.current = targetY
            velocityYRef.current = 0
          } else {
            currentYRef.current = targetY + nextDisp
            velocityYRef.current = nextVel
          }
        }

        if (Number.isNaN(lastAppliedY) || Math.abs(currentYRef.current - lastAppliedY) > 0.02) {
          lastAppliedY = currentYRef.current
          list.style.transform = `translate3d(0, ${currentYRef.current.toFixed(2)}px, 0)`
        }
      }

      if (active && !document.hidden) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const startLoop = (snapOnResume = false) => {
      if (!active || document.hidden || rafId) return
      if (snapOnResume) {
        snapNextFrameRef.current = true
      }
      lastTime = performance.now()
      rafId = window.requestAnimationFrame(tick)
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop()
      } else {
        const latestState = usePlayerStore.getState()
        const live = getLiveAudioPlaybackTime(latestState.currentTime)
        const nextIdx = findActiveLyricIndex(latestState.lyrics, live + latestState.lyricOffsetSec)
        if (nextIdx !== activeIdxRef.current) {
          activeIdxRef.current = nextIdx
          wordProgressCacheRef.current = []
          setActiveIdx(nextIdx)
        }
        if (performance.now() - lastWheelTimeRef.current > 900) {
          manualOffsetRef.current = 0
        }
        measureLayout()
        startLoop(true)
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    startLoop()
    return () => {
      active = false
      stopLoop()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [mounted, measureLayout, syncActiveWords])

  if (!mounted || !currentSong) return null

  const cover = getSongCover(currentSong, '400y400')
  const showFx = lyricFxMode !== 'off' && fxFailedMode !== lyricFxMode
  const songArtists = getSongArtistList(currentSong)
  const artistsText = songArtists.map((a) => a.name).filter(Boolean).join(' / ')
  const albumName = currentSong.al?.name ?? currentSong.album?.name ?? ''
  const albumId = currentSong.al?.id ?? currentSong.album?.id
  const audioBadge = showLyricAudioBadge ? formatAudioInfo(audioInfo) : ''

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    lastWheelTimeRef.current = performance.now()
    manualOffsetRef.current -= e.deltaY
    const layout = layoutCacheRef.current
    if (layout.vpH > 0) {
      if (layout.listH > layout.vpH * 0.72) {
        if (!browsingLyricsRef.current) {
          browsingLyricsRef.current = true
          setBrowsingLyrics(true)
        }
        if (browsingTimerRef.current) window.clearTimeout(browsingTimerRef.current)
        browsingTimerRef.current = window.setTimeout(() => {
          browsingLyricsRef.current = false
          setBrowsingLyrics(false)
          browsingTimerRef.current = 0
        }, 900)
      }
      const { baseY, minY, maxY } = computeLyricScrollBounds(layout)
      manualOffsetRef.current = Math.max(
        minY - baseY,
        Math.min(maxY - baseY, manualOffsetRef.current),
      )
    } else {
      manualOffsetRef.current = Math.max(-1200, Math.min(1200, manualOffsetRef.current))
    }
  }

  return (
    <div
      className={`am-lyric-surface fixed inset-0 top-[var(--am-player-height)] py-[clamp(6px,2cqh,16px)] z-30 bg-[#121214] overflow-hidden flex flex-col transition-opacity duration-300 ease-out will-change-[opacity] ${
        visible
          ? 'opacity-100'
          : 'opacity-0 pointer-events-none'
      }`}
    >
      {showFx ? (
        <LyricPsychedelicCanvas
          mode={lyricFxMode}
          songKey={currentSong.id}
          coverUrl={cover}
          isPlaying={isPlaying}
          active={open && visible}
          onUnavailable={() => setFxFailedMode(lyricFxMode)}
        />
      ) : (
        <FluidBackground coverUrl={cover} isPlaying={isPlaying} />
      )}
      <div
        className={`absolute inset-0 bg-gradient-to-b pointer-events-none ${
          showFx
            ? 'from-black/22 via-black/30 to-black/52'
            : 'from-black/15 via-black/22 to-black/45'
        }`}
      />
      {showFx && (
        <div className="absolute inset-0 bg-gradient-to-r from-black/8 via-black/28 to-black/58 pointer-events-none" />
      )}

      <div className="group relative z-20 mx-3 sm:mx-5 mb-2 flex shrink-0 justify-end">
        <div className="am-lyric-tools inline-flex items-center gap-0.5 max-w-full overflow-x-auto no-scrollbar whitespace-nowrap p-1 rounded-full bg-black/32 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.32),0_0_0_0.5px_rgba(255,255,255,0.12)] opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-300">
          {onOpenSimilar && (
            <button
              onClick={onOpenSimilar}
              title="相似歌曲与歌单推荐"
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/60 hover:text-white hover:bg-white/[0.1] focus:outline-none"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>相似</span>
            </button>
          )}
          {songChorus && songChorus.songId === currentSong.id && (
            <button
              onClick={() => {
                notifyAudioClockSeek(songChorus.startSec)
                seekManually(songChorus.startSec)
              }}
              title={`空降副歌（${formatChorusClock(songChorus.startSec)} - ${formatChorusClock(songChorus.endSec)}）`}
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/70 hover:text-white hover:bg-white/[0.1] focus:outline-none"
            >
              <Flame className="w-3.5 h-3.5 text-[var(--am-accent)]" />
              <span className="tabular-nums">副歌 {formatChorusClock(songChorus.startSec)}</span>
            </button>
          )}
          {onOpenPoster && (
            <button
              onClick={() => onOpenPoster(activeIdx >= 0 ? activeIdx : 0)}
              title="生成歌词分享卡片图片"
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/60 hover:text-white hover:bg-white/[0.1] focus:outline-none"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>海报</span>
            </button>
          )}
          {onOpenMemory && currentSong.id > 0 && (
            <button
              onClick={onOpenMemory}
              title="回忆坐标（第一次听这首歌）"
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/60 hover:text-white hover:bg-white/[0.1] focus:outline-none"
            >
              <History className="w-3.5 h-3.5" />
              <span>回忆</span>
            </button>
          )}
          {onOpenComments && (
            <button
              onClick={onOpenComments}
              title="查看评论"
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/60 hover:text-white hover:bg-white/[0.1] focus:outline-none"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>评论</span>
            </button>
          )}
          {lyrics.length > 0 && (scrapedLyricSource || !isWordSyncedLyrics(lyrics)) && (
            <button
              disabled={isScrapingLyric}
              onClick={() => void scrapeCurrentSongLyrics({ force: true, notify: true })}
              title={
                scrapedLyricSource
                  ? '歌词由刮削器补全，点击重新匹配'
                  : '当前为逐行歌词，点击尝试从多源匹配逐字歌词'
              }
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/70 hover:text-white hover:bg-white/[0.1] focus:outline-none disabled:opacity-50"
            >
              <Search className="w-3 h-3" />
              <span>
                {isScrapingLyric
                  ? '匹配中...'
                  : scrapedLyricSource
                    ? `刮削·${scrapedLyricSource}${isWordSyncedLyrics(lyrics) ? '·逐字' : ''}`
                    : '补全逐字'}
              </span>
            </button>
          )}
          {hasTranslation ? (
            <button
              onClick={() => setShowTranslation(!showTranslation)}
              title={showTranslation ? '关闭歌词翻译' : '开启歌词翻译'}
              className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition focus:outline-none ${
                showTranslation
                  ? 'text-white font-semibold bg-white/[0.16]'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>译</span>
            </button>
          ) : canTranslateWithBing ? (
            <button
              disabled={isTranslatingLyric}
              onClick={() => void translateCurrentSongLyrics({ manual: true })}
              title="使用必应翻译生成中文译文"
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium am-press cursor-pointer transition text-white/70 hover:text-white hover:bg-white/[0.1] focus:outline-none disabled:opacity-50"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isTranslatingLyric ? '翻译中...' : '必应翻译'}</span>
            </button>
          ) : null}
          {hasRomaji && (
            <button
              onClick={() => setShowRomaji(!showRomaji)}
              title={showRomaji ? '关闭罗马音' : '开启罗马音'}
              className={`h-7 px-2.5 rounded-full inline-flex items-center text-[11px] font-medium am-press cursor-pointer transition focus:outline-none ${
                showRomaji
                  ? 'text-white font-semibold bg-white/[0.16]'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              音
            </button>
          )}
          {lyrics.length > 0 && (
            <div className="inline-flex items-center gap-0.5 pl-1.5 ml-1 border-l border-white/15">
              <button
                onClick={() => adjustLyricOffset(-0.5)}
                title="歌词延后 0.5 秒"
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.1] cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                onClick={resetLyricOffset}
                title="点击重置歌词时间偏移"
                className="px-1.5 h-6 rounded-full text-[10px] font-mono tabular-nums text-white/75 hover:text-white hover:bg-white/[0.1] cursor-pointer"
              >
                {lyricOffsetSec === 0
                  ? '0.0s'
                  : `${lyricOffsetSec > 0 ? '+' : ''}${lyricOffsetSec.toFixed(1)}s`}
              </button>
              <button
                onClick={() => adjustLyricOffset(0.5)}
                title="歌词提前 0.5 秒"
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.1] cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        className={`relative z-10 flex-1 min-h-0 am-lyric-layout w-[min(1760px,94cqw)] mx-auto flex items-center justify-evenly overflow-hidden transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-y-0' : 'translate-y-4'
        }`}
      >
        <div className="am-lyric-info shrink-0 min-w-0 max-h-full flex flex-col items-center md:items-start text-center md:text-left">
          <div className="am-lyric-art w-full aspect-square flex justify-center">
            <LyricCoverStage
              src={cover}
              alt={displaySongName}
              isPlaying={isPlaying}
              drawerVisible={visible}
            />
          </div>
          <div
            onContextMenu={(e) =>
              openCopyMenu(e, [
                { label: '复制歌名', value: displaySongName, toastLabel: '歌名' },
                ...(artistsText
                  ? [
                      {
                        label: '复制歌名 - 歌手',
                        value: `${displaySongName} - ${artistsText}`,
                        toastLabel: '歌曲信息',
                      },
                    ]
                  : []),
              ])
            }
            className="w-full"
          >
            <MarqueeText
              watchKey={`${currentSong.id}-${displaySongName}`}
              align="center-md-left"
              fadePx={18}
              className="w-full text-[clamp(21px,2.15vw,30px)] font-bold text-white tracking-[-0.025em] leading-tight [text-shadow:0_2px_16px_rgba(0,0,0,0.58)]"
            >
              {displaySongName}
            </MarqueeText>
          </div>
          <MarqueeText
            watchKey={`${currentSong.id}-${artistsText}-${albumName}`}
            align="center-md-left"
            fadePx={18}
            speed={26}
            className="w-full text-[clamp(13px,1.15vw,16px)] text-white/65 mt-1.5"
          >
            {songArtists.map((ar, i, arr) => (
              <span key={`${ar.id}-${i}`} className="inline-flex items-center">
                <button
                  disabled={!ar.id}
                  onClick={() => {
                    onClose()
                    onOpenArtist(ar.id)
                  }}
                  onContextMenu={(e) =>
                    openCopyMenu(e, [
                      { label: `复制歌手「${ar.name}」`, value: ar.name, toastLabel: '歌手' },
                      ...(arr.length > 1
                        ? [{ label: '复制全部歌手', value: artistsText, toastLabel: '歌手' }]
                        : []),
                    ])
                  }
                  className="enabled:hover:text-white enabled:cursor-pointer transition"
                >
                  {ar.name}
                </button>
                {i < arr.length - 1 && <span className="mx-1 text-white/45">/</span>}
              </span>
            ))}
            {albumName && (
              <>
                <span className="mx-1.5 text-white/30">·</span>
                <button
                  disabled={!albumId}
                  onClick={() => {
                    if (albumId) {
                      onClose()
                      onOpenAlbum(albumId)
                    }
                  }}
                  onContextMenu={(e) =>
                    openCopyMenu(e, [
                      { label: `复制专辑「${albumName}」`, value: albumName, toastLabel: '专辑' },
                    ])
                  }
                  className="enabled:hover:text-white enabled:cursor-pointer transition"
                >
                  {albumName}
                </button>
              </>
            )}
          </MarqueeText>
          {(audioBadge ||
            (showLyricMemoryBadge && Boolean(lyricMemory?.firstListen) && Boolean(onOpenMemory))) && (
            <div className="am-lyric-badges mt-3 flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1 text-[11px] font-medium tracking-wide tabular-nums [text-shadow:0_1px_8px_rgba(0,0,0,0.45)]">
              {audioBadge && (
                <div className="max-w-full [overflow-wrap:anywhere] text-white/70">
                  {audioBadge}
                </div>
              )}
              {audioBadge && showLyricMemoryBadge && lyricMemory?.firstListen && onOpenMemory && (
                <span aria-hidden="true" className="text-white/25">|</span>
              )}
              {showLyricMemoryBadge && lyricMemory?.firstListen && onOpenMemory && (
                <button
                  type="button"
                  onClick={onOpenMemory}
                  title="查看完整回忆坐标与听歌记忆"
                  className="inline-flex items-center gap-1 text-white/80 hover:text-white am-press cursor-pointer transition"
                >
                  <History className="w-3 h-3 text-white/70 shrink-0" />
                  <span>
                    初听 {lyricMemory.firstListen.shortDate} · 相遇第{' '}
                    {lyricMemory.firstListen.companionshipDays} 天
                    {lyricMemory.totalPlayCount !== null ? ` · ${lyricMemory.totalPlayCount} 次` : ''}
                  </span>
                </button>
              )}
            </div>
          )}
          {showSpectrum && <AudioSpectrum isPlaying={isPlaying} />}
        </div>

        <div className="am-lyric-lines relative h-full max-h-[680px] min-w-0 min-h-0">
          <div
            aria-hidden={!emptyStage.visible}
            className={`absolute inset-0 z-10 flex items-center justify-center transition-[opacity,transform,scale,filter] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform,filter] ${
              emptyStage.visible
                ? 'opacity-100 scale-100 blur-none pointer-events-auto'
                : 'opacity-0 scale-[0.94] blur-[8px] pointer-events-none'
            }`}
          >
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="text-white/55 text-[clamp(18px,1.8vw,24px)] font-medium tracking-wide [text-shadow:0_2px_12px_rgba(0,0,0,0.4)]">
                {emptyStage.mode === 'scraping' ? '正在多源刮削歌词...' : '暂无歌词'}
              </p>
              <button
                type="button"
                tabIndex={emptyStage.visible ? 0 : -1}
                disabled={!emptyStage.visible || emptyStage.mode === 'scraping'}
                onClick={() => void scrapeCurrentSongLyrics({ force: true, notify: true })}
                className="h-8 px-4 am-lozenge bg-white/[0.12] hover:bg-white/[0.2] backdrop-blur-md text-xs font-medium text-white/90 inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-50 disabled:cursor-default transition-opacity duration-200"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{emptyStage.mode === 'scraping' ? '刮削中...' : '刮削歌词'}</span>
              </button>
            </div>
          </div>

          <div
            className={`absolute inset-0 ${
              lyrics.length > 0
                ? `opacity-100 scale-100 pointer-events-auto transition-[opacity,scale] duration-[560ms] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-[opacity,scale] ${
                    scrapedLyricSource ? 'delay-[90ms]' : 'delay-0'
                  }`
                : 'opacity-0 scale-[0.96] pointer-events-none transition-[opacity,scale] duration-300 delay-0 ease-out will-change-[opacity,scale]'
            }`}
          >
            <div
              ref={viewportRef}
              onWheel={handleWheel}
              className="relative w-full h-full overflow-hidden text-center md:text-left"
              style={{
                contain: 'layout style',
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, transparent 5%, rgba(0, 0, 0, 0.35) 16%, black 28%, black 72%, rgba(0, 0, 0, 0.35) 84%, transparent 95%, transparent 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, transparent 5%, rgba(0, 0, 0, 0.35) 16%, black 28%, black 72%, rgba(0, 0, 0, 0.35) 84%, transparent 95%, transparent 100%)',
              }}
            >
              <div
                ref={listRef}
                className={`px-3 py-3 will-change-transform transform-gpu flex flex-col gap-[clamp(16px,2.4vh,26px)] ${
                  browsingLyrics ? 'am-lyric-browsing' : ''
                }`}
              >
                {lyrics.map((line, idx) => {
                  const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx + 2
                  const active = idx === activeIdx
                  const hasWords = Boolean(active && line.words && line.words.length > 0)
                  const displayLineText = normalizeLyricSpaces(
                    convertLyricText(line.text, traditionalLyrics, tradConverter),
                  )
                  const displayTranslation = line.translation
                    ? normalizeLyricSpaces(
                        convertLyricText(line.translation, traditionalLyrics, tradConverter),
                      )
                    : ''
                  const displayWords = hasWords
                    ? convertLyricWords(line.words!, line.text, traditionalLyrics, tradConverter)
                    : null
                  const stateCls = active
                    ? LYRIC_DISTANCE_CLASSES[0]
                    : browsingLyrics
                      ? 'blur-none opacity-75 scale-[0.9]'
                      : LYRIC_DISTANCE_CLASSES[Math.min(dist, LYRIC_DISTANCE_CLASSES.length - 1)]
                  const nearFocus = browsingLyrics || active || dist <= 3
                  const animateEmerge = Boolean(scrapedLyricSource && !scrapeRevealDone && nearFocus)
                  const animateTrans = Boolean(bingTranslated && !transRevealDone && nearFocus)

                  return (
                    <div
                      key={`${line.time}-${idx}`}
                      ref={active ? activeLineRef : undefined}
                      onClick={() => {
                        const targetTime = Math.max(0, line.time - lyricOffsetSec)
                        manualOffsetRef.current = 0
                        velocityYRef.current = 0
                        browsingLyricsRef.current = false
                        setBrowsingLyrics(false)
                        if (browsingTimerRef.current) {
                          window.clearTimeout(browsingTimerRef.current)
                          browsingTimerRef.current = 0
                        }
                        wordProgressCacheRef.current = []
                        notifyAudioClockSeek(targetTime)
                        seekManually(targetTime)
                      }}
                      onContextMenu={(e) =>
                        openActionMenu(e, [
                          {
                            label: '复制本句歌词',
                            icon: 'copy',
                            onSelect: () => void copyTextWithToast(displayLineText, '歌词'),
                          },
                          ...(displayTranslation
                            ? [
                                {
                                  label: '复制原文 + 翻译',
                                  icon: 'copy' as const,
                                  onSelect: () =>
                                    void copyTextWithToast(
                                      `${displayLineText}\n${displayTranslation}`,
                                      '歌词与翻译',
                                    ),
                                },
                              ]
                            : []),
                          {
                            label: '复制歌词及出处',
                            icon: 'copy',
                            onSelect: () =>
                              void copyTextWithToast(
                                `「${displayLineText}」—— ${displaySongName} / ${artistsText}`,
                                '歌词出处',
                              ),
                          },
                          ...(onOpenPoster
                            ? [
                                { separator: true as const },
                                {
                                  label: '生成歌词分享卡片…',
                                  icon: 'share' as const,
                                  onSelect: () => onOpenPoster(idx),
                                },
                              ]
                            : []),
                        ])
                      }
                      className={`min-w-0 cursor-pointer origin-center md:origin-left am-lyric-line ${
                        nearFocus ? 'transform-gpu' : ''
                      } ${
                        !browsingLyrics && !active && dist <= 3
                          ? 'hover:!blur-none hover:opacity-90 hover:scale-[0.94]'
                          : ''
                      } ${stateCls}`}
                    >
                      <div
                        className={animateEmerge ? 'am-lyric-emerge' : undefined}
                        style={
                          animateEmerge
                            ? { animationDelay: `${85 + Math.min(dist, 4) * 45}ms` }
                            : undefined
                        }
                      >
                        <p
                          className={`text-[clamp(22px,2.45vw,34px)] font-bold text-white leading-[1.3] tracking-[-0.02em] break-words ${
                            hasWords
                              ? active
                                ? '[filter:drop-shadow(0_2px_12px_rgba(0,0,0,0.72))_drop-shadow(0_0_16px_rgba(255,255,255,0.2))]'
                                : '[filter:drop-shadow(0_2px_10px_rgba(0,0,0,0.58))]'
                              : active
                                ? '[text-shadow:0_2px_18px_rgba(0,0,0,0.7),0_0_24px_rgba(255,255,255,0.24)]'
                                : '[text-shadow:0_2px_14px_rgba(0,0,0,0.62)]'
                          }`}
                        >
                          {hasWords && displayWords
                            ? line.words!.map((_, wi) => (
                                <span
                                  key={`${idx}-${wi}`}
                                  ref={(el) => {
                                    wordSpanRefs.current[wi] = el
                                  }}
                                  className="am-karaoke-word"
                                >
                                  {normalizeLyricSpaces(displayWords[wi] ?? '')}
                                </span>
                              ))
                            : displayLineText}
                        </p>
                        {showRomaji && line.romaji && (
                          <p
                            className={`text-[clamp(12px,1.05vw,15px)] font-normal mt-1 leading-snug tracking-wide break-words ${
                              active ? 'text-white/65' : 'text-white/45'
                            }`}
                          >
                            {normalizeLyricSpaces(line.romaji)}
                          </p>
                        )}
                        {line.translation && (
                          <div
                            className={`grid transition-[grid-template-rows,opacity,filter] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              animateTrans ? 'am-trans-enter' : ''
                            } ${
                              showTranslation
                                ? 'grid-rows-[1fr] opacity-100 blur-none'
                                : 'grid-rows-[0fr] opacity-0 blur-[4px] pointer-events-none'
                            }`}
                            style={
                              animateTrans
                                ? { animationDelay: `${Math.min(dist, 3) * 32}ms` }
                                : undefined
                            }
                          >
                            <div className="overflow-hidden min-h-0">
                              <p
                                className={`text-[clamp(14px,1.18vw,17px)] font-medium pt-1.5 leading-snug break-words [text-shadow:0_1px_12px_rgba(0,0,0,0.65)] ${
                                  active ? 'text-white/85' : 'text-white/70'
                                }`}
                              >
                                {displayTranslation}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
