import { useCallback, useEffect, useMemo, useState } from 'react'
import { getSongArtists, getSongCover } from '../api/netease'
import { findActiveLyricIndex } from '../core/lyricParser'
import { usePlayerStore } from '../store/playerStore'

export function useDesktopIntegration() {
  const {
    currentSong,
    isPlaying,
    currentTime,
    lyricOffsetSec,
    duration,
    lyrics,
    volume,
    togglePlay,
    prevSong,
    nextSong,
    setVolume,
    seekTo,
  } = usePlayerStore()

  const [desktopLyricOpen, setDesktopLyricOpen] = useState(false)

  const activeLyric = useMemo(() => {
    if (!currentSong) {
      return { text: 'cTunes · 桌面歌词', translation: '' }
    }
    if (lyrics.length === 0) {
      return {
        text: currentSong.name,
        translation: getSongArtists(currentSong),
      }
    }
    const idx = findActiveLyricIndex(lyrics, currentTime + lyricOffsetSec)
    if (idx < 0) {
      return {
        text: currentSong.name,
        translation: getSongArtists(currentSong),
      }
    }
    return {
      text: lyrics[idx].text || currentSong.name,
      translation: lyrics[idx].translation || '',
    }
  }, [currentSong, lyrics, currentTime, lyricOffsetSec])

  useEffect(() => {
    const title = currentSong ? currentSong.name : 'cTunes'
    const artist = currentSong ? getSongArtists(currentSong) : ''
    window.electronAPI?.syncPlaybackState?.({ title, artist, isPlaying })
  }, [currentSong, isPlaying])

  useEffect(() => {
    if (!desktopLyricOpen) return
    window.electronAPI?.updateDesktopLyric?.({
      text: activeLyric.text,
      translation: activeLyric.translation,
      isPlaying,
    })
  }, [desktopLyricOpen, activeLyric.text, activeLyric.translation, isPlaying])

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
    if (duration > 0 && Number.isFinite(currentTime)) {
      try {
        ms.setPositionState({
          duration,
          playbackRate: 1,
          position: Math.min(duration, Math.max(0, currentTime)),
        })
      } catch {
      }
    }
  }, [currentTime, duration])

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
        seekTo(details.seekTime)
      }
    })
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10
      seekTo(Math.max(0, usePlayerStore.getState().currentTime - offset))
    })
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset ?? 10
      const dur = usePlayerStore.getState().duration
      seekTo(Math.min(dur || 0, usePlayerStore.getState().currentTime + offset))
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
  }, [togglePlay, prevSong, nextSong, seekTo, volume])

  const handleToggleDesktopLyric = useCallback(async () => {
    if (!window.electronAPI?.toggleDesktopLyric) return
    const next = await window.electronAPI.toggleDesktopLyric()
    setDesktopLyricOpen(Boolean(next))
  }, [])

  return {
    desktopLyricOpen,
    activeLyric,
    handleToggleDesktopLyric,
  }
}
