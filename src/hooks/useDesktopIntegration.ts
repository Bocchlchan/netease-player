import { useCallback, useEffect, useRef, useState } from 'react'
import { getSongArtists, getSongCover } from '../api/netease'
import { getAudioFxOption, getAudioFxRate } from '../core/audioFx'
import { findActiveLyricIndex, normalizeLyricSpaces } from '../core/lyricParser'
import { convertLyricText, convertLyricWords, useTraditionalConverter } from '../core/lyricScript'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { useAudioFxStore } from '../store/audioFxStore'
import { usePlayerStore } from '../store/playerStore'
import { useNativePlayback } from '../store/audioPrefsStore'
import { showToastMessage } from '../store/toastStore'

export function useDesktopIntegration(onToggleLikeCurrent?: () => void) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const traditionalLyrics = usePlayerStore((s) => s.traditionalLyrics)
  const fxMode = useAudioFxStore((s) => s.mode)
  const tradConverter = useTraditionalConverter(traditionalLyrics)
  const isNative = useNativePlayback()
  const toggleLikeRef = useRef(onToggleLikeCurrent)
  useEffect(() => {
    toggleLikeRef.current = onToggleLikeCurrent
  }, [onToggleLikeCurrent])
  const {
    togglePlay,
    prevSong,
    nextSong,
    setVolume,
    seekManually,
  } = usePlayerStore.getState()
  const [desktopLyricOpen, setDesktopLyricOpen] = useState(false)

  useEffect(() => {
    const title = currentSong
      ? formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)
      : 'cTunes'
    const artist = currentSong ? getSongArtists(currentSong) : ''
    window.electronAPI?.syncPlaybackState?.({ title, artist, isPlaying, nativeOutput: isNative, hasTrack: Boolean(currentSong) })
  }, [currentSong, isPlaying, autoUncensorLyricEnabled, isNative])

  // Listen outside React so each audio tick doesn't re-render the entire app.
  useEffect(() => {
    const send = window.electronAPI?.updateDesktopLyric
    if (!desktopLyricOpen || !send) return
    let last:
      | {
          lineKey: string
          text: string
          translation: string
          isPlaying: boolean
          playbackRate: number
          hasWords: boolean
          baseTime: number
          basePerf: number
          syncSeq: number
        }
      | undefined
    const sync = (state: ReturnType<typeof usePlayerStore.getState>) => {
      const {
        currentSong,
        lyrics,
        currentTime,
        lyricOffsetSec,
        isPlaying,
        playbackRate,
        traditionalLyrics,
      } = state
      const adjTime = currentTime + lyricOffsetSec
      const activeIdx = findActiveLyricIndex(lyrics, adjTime)
      const line = lyrics[activeIdx]
      const text = line?.text
        ? convertLyricText(line.text, traditionalLyrics, tradConverter)
        : currentSong?.name || 'cTunes · 桌面歌词'
      const translation = line
        ? convertLyricText(line.translation || '', traditionalLyrics, tradConverter)
        : currentSong
          ? getSongArtists(currentSong)
          : ''
      const lineWords = line?.words?.length
        ? convertLyricWords(line.words, line.text, traditionalLyrics, tradConverter)
        : null
      const words = lineWords
        ? line!.words!.map((w, wi) => ({
            start: w.start,
            duration: w.duration > 0 ? w.duration : 0.01,
            text: normalizeLyricSpaces(lineWords[wi] ?? ''),
          }))
        : []
      const hasWords = words.length > 0
      const lineKey = `${currentSong?.id ?? 0}:${activeIdx}:${hasWords ? 'w' : 'l'}:${text}:${translation}`
      const curFx = useAudioFxStore.getState().mode
      const effectiveRate = isNative ? getAudioFxRate(curFx) : curFx === 'off' ? playbackRate : getAudioFxRate(curFx)
      const now = performance.now()
      const expectedTime = last
        ? last.isPlaying
          ? last.baseTime + ((now - last.basePerf) / 1000) * last.playbackRate
          : last.baseTime
        : adjTime
      const driftThreshold = isPlaying ? 0.18 : 0.05
      const needsSync =
        !last ||
        last.lineKey !== lineKey ||
        last.isPlaying !== isPlaying ||
        last.playbackRate !== effectiveRate ||
        (hasWords && Math.abs(adjTime - expectedTime) > driftThreshold)
      if (!needsSync) return

      const syncSeq = (last?.syncSeq ?? 0) + 1
      last = {
        lineKey,
        text,
        translation,
        isPlaying,
        playbackRate: effectiveRate,
        hasWords,
        baseTime: adjTime,
        basePerf: now,
        syncSeq,
      }
      send({
        text,
        translation,
        isPlaying,
        words,
        playbackTime: adjTime,
        playbackRate: effectiveRate,
        lineKey,
        syncSeq,
      })
    }
    sync(usePlayerStore.getState())
    return usePlayerStore.subscribe(sync)
  }, [desktopLyricOpen, tradConverter, isNative, fxMode])

  const handleToggleDesktopLyric = useCallback(async () => {
    if (!window.electronAPI?.toggleDesktopLyric) return
    try {
      const next = await window.electronAPI.toggleDesktopLyric()
      setDesktopLyricOpen(Boolean(next))
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '无法打开桌面歌词')
    }
  }, [])

  useEffect(() => {
    const offCmd = window.electronAPI?.onPlayerCommand?.((cmd) => {
      if (cmd === 'toggle') {
        togglePlay()
      } else if (cmd === 'prev') {
        void prevSong()
      } else if (cmd === 'next') {
        void nextSong()
      } else if (cmd === 'volUp') {
        const cur = usePlayerStore.getState().volume
        setVolume(Math.min(1, Number((cur + 0.08).toFixed(2))))
      } else if (cmd === 'volDown') {
        const cur = usePlayerStore.getState().volume
        setVolume(Math.max(0, Number((cur - 0.08).toFixed(2))))
      } else if (cmd === 'toggleLyric') {
        void handleToggleDesktopLyric()
      } else if (cmd === 'toggleLike') {
        toggleLikeRef.current?.()
      } else if (cmd === 'cycleFx') {
        const next = useAudioFxStore.getState().cycleMode()
        if (!next) {
          showToastMessage('一起听中暂不可用')
        } else {
          showToastMessage(`音效模式：${getAudioFxOption(next).label}`)
        }
      }
    })
    const offLyric = window.electronAPI?.onDesktopLyricStateChange?.((visible) => {
      setDesktopLyricOpen(visible)
    })
    return () => {
      offCmd?.()
      offLyric?.()
    }
  }, [togglePlay, prevSong, nextSong, setVolume, handleToggleDesktopLyric])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    if (currentSong) {
      const cover = getSongCover(currentSong, '500y500')
      ms.metadata = new MediaMetadata({
        title: formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled),
        artist: getSongArtists(currentSong),
        album: currentSong.al?.name ?? currentSong.album?.name ?? '',
        artwork: cover ? [{ src: cover, sizes: '500x500', type: 'image/jpeg' }] : [],
      })
    } else {
      ms.metadata = null
    }
    ms.playbackState = isPlaying ? 'playing' : currentSong ? 'paused' : 'none'
  }, [currentSong, isPlaying, autoUncensorLyricEnabled])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const syncPosition = ({ currentTime, duration, playbackRate }: ReturnType<typeof usePlayerStore.getState>) => {
      if (!(duration > 0) || !Number.isFinite(currentTime)) return
      try {
        const curFx = useAudioFxStore.getState().mode
        const rate = isNative ? getAudioFxRate(curFx) : curFx === 'off' ? playbackRate : getAudioFxRate(curFx)
        ms.setPositionState({
          duration,
          playbackRate: rate,
          position: Math.min(duration, Math.max(0, currentTime)),
        })
      } catch {
        // Some platforms expose mediaSession without position support.
      }
    }
    syncPosition(usePlayerStore.getState())
    return usePlayerStore.subscribe((state, prev) => {
      if (state.currentTime !== prev.currentTime || state.duration !== prev.duration ||
          state.playbackRate !== prev.playbackRate) syncPosition(state)
    })
  }, [isNative, fxMode])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler)
      } catch {
      }
    }
    safeSet('play', () => {
      if (!usePlayerStore.getState().isPlaying) togglePlay()
    })
    safeSet('pause', () => {
      if (usePlayerStore.getState().isPlaying) togglePlay()
    })
    safeSet('previoustrack', () => void prevSong())
    safeSet('nexttrack', () => void nextSong())
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seekManually(details.seekTime)
      }
    })
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10
      seekManually(Math.max(0, usePlayerStore.getState().currentTime - offset))
    })
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset ?? 10
      const dur = usePlayerStore.getState().duration
      seekManually(Math.min(dur || 0, usePlayerStore.getState().currentTime + offset))
    })
    return () => {
      safeSet('play', null)
      safeSet('pause', null)
      safeSet('previoustrack', null)
      safeSet('nexttrack', null)
      safeSet('seekto', null)
      safeSet('seekbackward', null)
      safeSet('seekforward', null)
    }
  }, [togglePlay, prevSong, nextSong, seekManually])

  return {
    desktopLyricOpen,
    handleToggleDesktopLyric,
  }
}
