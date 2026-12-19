import { useCallback, useEffect, useState } from 'react'
import { getSongArtists, getSongCover } from '../api/netease'
import { findActiveLyricIndex } from '../core/lyricParser'
import { convertLyricText, useTraditionalConverter } from '../core/lyricScript'
import { usePlayerStore } from '../store/playerStore'
import { useAudioPrefsStore } from '../store/audioPrefsStore'
import { showToastMessage } from '../store/toastStore'

export function useDesktopIntegration() {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const traditionalLyrics = usePlayerStore((s) => s.traditionalLyrics)
  const tradConverter = useTraditionalConverter(traditionalLyrics)
  const isWasapi = useAudioPrefsStore((s) => s.outputEngine !== 'webview' && Boolean(window.electronAPI?.hifiPlay))
  const {
    togglePlay,
    prevSong,
    nextSong,
    setVolume,
    seekManually,
  } = usePlayerStore.getState()
  const [desktopLyricOpen, setDesktopLyricOpen] = useState(false)

  useEffect(() => {
    const title = currentSong ? currentSong.name : 'cTunes'
    const artist = currentSong ? getSongArtists(currentSong) : ''
    window.electronAPI?.syncPlaybackState?.({ title, artist, isPlaying })
  }, [currentSong, isPlaying])

  // Listen outside React so each audio tick doesn't re-render the entire app.
  useEffect(() => {
    const send = window.electronAPI?.updateDesktopLyric
    if (!desktopLyricOpen || !send) return
    let last: { text: string; translation: string; isPlaying: boolean } | undefined
    const sync = (state: ReturnType<typeof usePlayerStore.getState>) => {
      const { currentSong, lyrics, currentTime, lyricOffsetSec, isPlaying, traditionalLyrics } = state
      const line = lyrics[findActiveLyricIndex(lyrics, currentTime + lyricOffsetSec)]
      const text = line?.text
        ? convertLyricText(line.text, traditionalLyrics, tradConverter)
        : currentSong?.name || 'cTunes · 桌面歌词'
      const translation = line
        ? convertLyricText(line.translation || '', traditionalLyrics, tradConverter)
        : currentSong
          ? getSongArtists(currentSong)
          : ''
      if (last?.text === text && last.translation === translation && last.isPlaying === isPlaying) return
      last = { text, translation, isPlaying }
      send(last)
    }
    sync(usePlayerStore.getState())
    return usePlayerStore.subscribe(sync)
  }, [desktopLyricOpen, tradConverter])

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
      }
    })
    const offLyric = window.electronAPI?.onDesktopLyricStateChange?.((visible) => {
      setDesktopLyricOpen(visible)
    })
    return () => {
      offCmd?.()
      offLyric?.()
    }
  }, [togglePlay, prevSong, nextSong, setVolume])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    if (currentSong) {
      const cover = getSongCover(currentSong, '500y500')
      ms.metadata = new MediaMetadata({
        title: currentSong.name,
        artist: getSongArtists(currentSong),
        album: currentSong.al?.name ?? currentSong.album?.name ?? '',
        artwork: cover ? [{ src: cover, sizes: '500x500', type: 'image/jpeg' }] : [],
      })
    } else {
      ms.metadata = null
    }
    ms.playbackState = isPlaying ? 'playing' : currentSong ? 'paused' : 'none'
  }, [currentSong, isPlaying])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const syncPosition = ({ currentTime, duration, playbackRate }: ReturnType<typeof usePlayerStore.getState>) => {
      if (!(duration > 0) || !Number.isFinite(currentTime)) return
      try {
        ms.setPositionState({
          duration,
          playbackRate: isWasapi ? 1 : playbackRate,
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
  }, [isWasapi])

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

  const handleToggleDesktopLyric = useCallback(async () => {
    if (!window.electronAPI?.toggleDesktopLyric) return
    try {
      const next = await window.electronAPI.toggleDesktopLyric()
      setDesktopLyricOpen(Boolean(next))
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '无法打开桌面歌词')
    }
  }, [])

  return {
    desktopLyricOpen,
    handleToggleDesktopLyric,
  }
}
