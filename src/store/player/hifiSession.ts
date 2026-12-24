import type { HifiStatus } from '../../api/types'
import {
  clearExternalPlaybackClock, clearExternalSpectrum, notifyAudioClockSeek,
  setExternalPlaybackClock, setExternalSpectrum,
} from '../../core/audioReactive'
import { getAudioFxRate } from '../../core/audioFx'
import { useAudioFxStore } from '../audioFxStore'
import { useAudioPrefsStore } from '../audioPrefsStore'
import { outputGain } from '../../core/equalizer'
import { useEqualizerStore } from '../equalizerStore'
import { useListenTogetherStore } from '../listenTogetherStore'
import { usePlayerStore, type PreparedSongPayload } from '../playerStore'
import { showToastMessage } from '../toastStore'
import { saveLastPosition } from './persistence'
import type { createPlayReports } from './playReports'
import { canAutoMix } from './queue'

function resolveSource(url: string) {
  if (window.__CTUNES_MEDIA_URL__ && url.startsWith(`${window.__CTUNES_MEDIA_URL__}?`)) {
    const path = new URL(url).searchParams.get('path')
    if (path) return { source: path, isLocal: true }
  }
  return { source: url, isLocal: false }
}

export function createHifiSession(reports: ReturnType<typeof createPlayReports>) {
  let current = ''
  let released = Promise.resolve()
  let next: { id: string; payload?: PreparedSongPayload } | null = null
  let lastSavedPos = { songId: 0, time: 0 }
  let warnedOfDeferredRate = false
  const player = usePlayerStore.getState
  const prefs = useAudioPrefsStore.getState

  function stop(keepError = false) {
    current = ''
    next = null
    warnedOfDeferredRate = false
    clearExternalPlaybackClock()
    clearExternalSpectrum()
    if (!keepError) prefs().setHifiStatus(null, true)
    released = Promise.resolve(window.electronAPI?.hifiStop?.()).catch(() => {
      showToastMessage('释放音频设备失败，请检查当前输出设备')
    })
  }

  function fail(id: string, error: unknown) {
    if (!id || id !== current) return
    stop(true)
    player().setIsPlaying(false)
    showToastMessage(error instanceof Error ? error.message : String(error || '音频输出异常'))
  }

  function start(url: string, startSec: number) {
    const api = window.electronAPI
    if (!api?.hifiPlay) return
    const { nativeDeviceId, loudnessNormalize, setHifiStatus } = prefs()
    const eq = useEqualizerStore.getState().config
    const { mode: fxMode, reverbEnabled: fxReverb } = useAudioFxStore.getState()
    const trackId = crypto.randomUUID()
    current = trackId
    next = null
    setHifiStatus(null, true)
    clearExternalSpectrum()
    setExternalPlaybackClock(startSec, false, getAudioFxRate(fxMode))
    notifyAudioClockSeek(startSec)
    void api.hifiPlay({
      ...resolveSource(url), trackId, startSec,
      deviceId: nativeDeviceId, loudnessNormalize,
      volume: player().volume, eqEnabled: eq.enabled, eqBands: eq.bands, eqGain: outputGain(eq),
      fxMode, fxReverb,
    }).catch((err) => fail(trackId, err))
  }

  function clearPreload() {
    if (!next) return
    next = null
    void window.electronAPI?.hifiClearPreload?.()
  }

  async function preload(forTrackId: string) {
    const api = window.electronAPI
    const song = player().pickNextQueueSong()
    if (!api?.hifiPreload || !song || song.id === player().currentSong?.id) return
    const id = crypto.randomUUID()
    next = { id }
    const payload = await player().prepareSongPayload(song)
    if (!payload || current !== forTrackId || next?.id !== id || !canAutoMix(player(), song.id)) return
    next.payload = payload
    try {
      await api.hifiPreload({ ...resolveSource(payload.url), forTrackId, trackId: id })
    } catch {
      // Normal end-of-track handling will advance the queue instead.
      if (next?.id === id) next.payload = undefined
    }
  }

  function onState(status: HifiStatus) {
    if (!current || status.trackId !== current) return
    prefs().setHifiStatus(status, true)
    if (!status.active) return
    if (status.rateMatchDeferred && !warnedOfDeferredRate) {
      showToastMessage(
        '输出设备正在使用中。DAC 采样率暂不切换，本曲按所选音质重采样输出。',
        true,
      )
      warnedOfDeferredRate = true
    } else if (!status.rateMatchDeferred) {
      warnedOfDeferredRate = false
    }
    const state = player()
    if (status.isPlaying) state.markPlayed()
    if (status.durationSec > 0) state.setDuration(status.durationSec)
    if (!state.seekTarget && state.pendingSeekTime === null) {
      const fxRate = getAudioFxRate(useAudioFxStore.getState().mode)
      setExternalPlaybackClock(status.positionSec, status.isPlaying, fxRate)
      state.setCurrentTime(status.positionSec)
      if (state.currentSong && state.currentSong.id > 0) {
        if (lastSavedPos.songId !== state.currentSong.id || Math.abs(status.positionSec - lastSavedPos.time) >= 2.5) {
          saveLastPosition(state.currentSong.id, status.positionSec)
          lastSavedPos = { songId: state.currentSong.id, time: status.positionSec }
        }
      }
      reports.sample({ currentTime: status.positionSec, playbackRate: fxRate, seeking: false })
    }
    const remaining = status.durationSec - status.positionSec
    if (!next && status.isPlaying && status.durationSec >= 24 && remaining <= 16 && remaining > 1 &&
        !useListenTogetherStore.getState().inRoom && canAutoMix(state)) {
      void preload(current)
    }
  }

  function ended({ trackId }: { trackId: string }) {
    if (trackId !== current) return
    current = ''
    next = null
    clearExternalPlaybackClock()
    clearExternalSpectrum()
    reports.finish()
    const state = player()
    if (state.currentSong && state.currentSong.id > 0) {
      saveLastPosition(state.currentSong.id, 0)
      lastSavedPos = { songId: state.currentSong.id, time: 0 }
    }
    const room = useListenTogetherStore.getState()
    if (state.sleepTimerMode === 'afterTrack') {
      state.clearSleepTimer()
      state.setIsPlaying(false)
      showToastMessage('本首播完定时关闭已生效，已暂停播放')
    } else if (room.inRoom && room.roomMode === 'multi') {
      room.onMultiTrackEnded?.()
    } else if (state.playMode === 'loop' && !state.queuedNext && state.audioUrl) {
      reports.select(state.currentSong, 0)
      start(state.audioUrl, 0)
    } else {
      void state.nextSong(true)
    }
  }

  function subscribe() {
    const api = window.electronAPI
    const unsubs = [
      api?.onHifiState?.(onState),
      api?.onHifiEnded?.(ended),
      api?.onHifiError?.(({ trackId, message }) => fail(trackId, message)),
      api?.onHifiSpectrum?.(({ bars, bass, energy }) => {
        if (current) setExternalSpectrum(bars, bass, energy)
      }),
      api?.onHifiGapless?.(({ trackId }) => {
        if (!current || !next?.payload || next.id !== trackId) return
        const { payload } = next
        if (!canAutoMix(player(), payload.song.id)) {
          stop()
          void player().nextSong(true)
          return
        }
        current = trackId
        next = null
        reports.finish()
        reports.select(payload.song, 0)
        setExternalPlaybackClock(0, true)
        notifyAudioClockSeek(0)
        player().commitAutoMixTrack(payload, 0)
      }),
    ]
    return () => {
      for (const unsubscribe of unsubs) unsubscribe?.()
      stop()
    }
  }

  function sync(reload: boolean) {
    const state = player()
    const { audioUrl, isPlaying, currentTime, pendingSeekTime } = state
    const position = pendingSeekTime ?? currentTime
    if (reload) reports.select(audioUrl ? state.currentSong : null, position)
    if (pendingSeekTime !== null && audioUrl) state.clearPendingSeek()
    if (!audioUrl || (reload && !isPlaying)) {
      stop()
    } else if (isPlaying && (reload || !current)) {
      start(audioUrl, position)
    } else if (current) {
      const id = current
      setExternalPlaybackClock(position, isPlaying, getAudioFxRate(useAudioFxStore.getState().mode))
      const api = window.electronAPI
      const action = isPlaying ? api?.hifiResume?.() : api?.hifiPause?.()
      void action?.catch((err) => fail(id, err))
    }
  }

  function seek(time: number) {
    if (current) void window.electronAPI?.hifiSeek?.(time)
    setExternalPlaybackClock(time, player().isPlaying, getAudioFxRate(useAudioFxStore.getState().mode))
    reports.anchor(time)
    notifyAudioClockSeek(time)
  }

  return { subscribe, sync, clearPreload, seek, whenStopped: () => released }
}
