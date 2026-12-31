import { useCallback, useEffect, useRef, useState } from 'react'
import { getSongFeatures } from '../api/catalog'
import { getAudioFxRate } from '../core/audioFx'
import { planSmartAutoMix, type SmartMixPlan } from '../core/smartAutomix'
import {
  attachDualAudioMixer,
  cancelMixAutomation,
  getOutputEnergy,
  notifyAudioClockSeek,
  rampDeckGain,
  registerAudioDecks,
  resumeAudioContext,
  scheduleMixAutomation,
  setActiveAudioDeck,
  setAudioOutputDevice,
  setDeckMixParams,
  setExternalPlaybackClock,
  setPlaybackActive,
} from '../core/audioReactive'
import { useAudioFxStore } from '../store/audioFxStore'
import { useAudioPrefsStore, useWasapiPlayback } from '../store/audioPrefsStore'
import { createHifiSession } from '../store/player/hifiSession'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore, type PreparedSongPayload } from '../store/playerStore'
import { canAutoMix } from '../store/player/queue'
import { createPlayReports } from '../store/player/playReports'
import { saveLastPlaying, saveLastPosition } from '../store/player/persistence'
import { showToastMessage } from '../store/toastStore'

interface MixSession {
  outgoingDeck: 0 | 1
  incomingDeck: 0 | 1
  startedAt: number
  durationMs: number
  handedOver: boolean
  prepared: PreparedSongPayload
}

interface PreparedSlot {
  forEpoch: number
  candidateId?: number
  payload: PreparedSongPayload | null
  plan?: SmartMixPlan
  status: 'idle' | 'loading' | 'ready' | 'failed'
}

function isMixCurrent(slot: PreparedSlot) {
  const state = usePlayerStore.getState()
  return state.trackEpoch === slot.forEpoch && !useListenTogetherStore.getState().inRoom &&
    canAutoMix(state, slot.candidateId)
}

export function useAudioEngine() {
  const deck0Ref = useRef<HTMLAudioElement | null>(null)
  const deck1Ref = useRef<HTMLAudioElement | null>(null)
  const activeDeckRef = useRef<0 | 1>(0)
  const loadedEpochRef = useRef<number>(-1)
  const loadedDeckUrlRef = useRef<[string | null, string | null]>([null, null])
  const mixerAttachedRef = useRef(false)
  const mixSessionRef = useRef<MixSession | null>(null)
  const mixHandoverTimerRef = useRef<number | null>(null)
  const mixFinishTimerRef = useRef<number | null>(null)
  const mixFallbackIntervalRef = useRef<number | null>(null)
  const stallTimerRef = useRef<number | null>(null)
  const pauseFadeTimerRef = useRef<number | null>(null)
  const recoveringRef = useRef(false)
  const audioErrorSkipsRef = useRef(0)
  const recoveryAttemptRef = useRef<{ songId: number; attempts: number }>({
    songId: 0,
    attempts: 0,
  })
  const preparedRef = useRef<PreparedSlot>({ forEpoch: -1, payload: null, status: 'idle' })
  const hifiEngineKeyRef = useRef('')
  const lowEnergySinceRef = useRef(0)
  const lastSavedPosRef = useRef<{ songId: number; time: number }>({ songId: 0, time: 0 })
  const [reports] = useState(createPlayReports)
  const [hifi] = useState(() => createHifiSession(reports))

  const queue = usePlayerStore((s) => s.queue)
  const currentIndex = usePlayerStore((s) => s.currentIndex)
  const currentSong = usePlayerStore((s) => s.currentSong)
  const audioUrl = usePlayerStore((s) => s.audioUrl)
  const trackEpoch = usePlayerStore((s) => s.trackEpoch)
  const automixEnabled = usePlayerStore((s) => s.automixEnabled)
  const isLoadingUrl = usePlayerStore((s) => s.isLoadingUrl)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const volume = usePlayerStore((s) => s.volume)
  const playbackRate = usePlayerStore((s) => s.playbackRate)
  const fxMode = useAudioFxStore((s) => s.mode)
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode)
  const sleepTimerEndAt = usePlayerStore((s) => s.sleepTimerEndAt)
  const playMode = usePlayerStore((s) => s.playMode)
  const seekTarget = usePlayerStore((s) => s.seekTarget)
  const outputDeviceId = useAudioPrefsStore((s) => s.outputDeviceId)
  const outputEngine = useAudioPrefsStore((s) => s.outputEngine)
  const wasapiDeviceId = useAudioPrefsStore((s) => s.wasapiDeviceId)
  const fadeOnPause = useAudioPrefsStore((s) => s.fadeOnPause)
  const isHifiEngine = useWasapiPlayback()
  const hifiEngineKey = isHifiEngine
    ? `${outputEngine === 'webview' ? 'wasapi-shared' : outputEngine}|${wasapiDeviceId}`
    : 'webview'
  const {
    setIsAutomixing,
    setIsPlaying,
    clearSleepTimer,
    pickNextQueueSong,
    prepareSongPayload,
    commitAutoMixTrack,
    nextSong,
    setCurrentTime,
    setDuration,
    clearPendingSeek,
    clearSeekTarget,
  } = usePlayerStore.getState()
  const inListenTogetherRoom = useListenTogetherStore((s) => s.inRoom)

  const getDeck = useCallback((idx: 0 | 1): HTMLAudioElement | null => {
    return idx === 0 ? deck0Ref.current : deck1Ref.current
  }, [])

  const clearMixTimers = useCallback(() => {
    if (mixHandoverTimerRef.current !== null) {
      window.clearTimeout(mixHandoverTimerRef.current)
      mixHandoverTimerRef.current = null
    }
    if (mixFinishTimerRef.current !== null) {
      window.clearTimeout(mixFinishTimerRef.current)
      mixFinishTimerRef.current = null
    }
    if (mixFallbackIntervalRef.current !== null) {
      window.clearInterval(mixFallbackIntervalRef.current)
      mixFallbackIntervalRef.current = null
    }
  }, [])

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current)
      stallTimerRef.current = null
    }
  }, [])

  const clearPauseFadeTimer = useCallback(() => {
    if (pauseFadeTimerRef.current !== null) {
      window.clearTimeout(pauseFadeTimerRef.current)
      pauseFadeTimerRef.current = null
    }
  }, [])

  const setDeckSource = useCallback(
    (idx: 0 | 1, url: string | null) => {
      const el = getDeck(idx)
      if (!el) return
      loadedDeckUrlRef.current[idx] = url
      if (!url) {
        el.pause()
        el.removeAttribute('src')
        el.load()
        return
      }
      el.crossOrigin = url.startsWith('http') ? 'anonymous' : null
      el.preload = 'auto'
      const curFx = useAudioFxStore.getState().mode
      const pitched = el as HTMLAudioElement & {
        preservesPitch?: boolean
        mozPreservesPitch?: boolean
        webkitPreservesPitch?: boolean
      }
      const preserve = curFx === 'off'
      if ('preservesPitch' in pitched) pitched.preservesPitch = preserve
      if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = preserve
      if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = preserve
      el.playbackRate = curFx === 'off' ? usePlayerStore.getState().playbackRate : getAudioFxRate(curFx)
      el.src = url
      el.load()
    },
    [getDeck],
  )

  const applyDeckMix = useCallback(
    (idx: 0 | 1, gain: number, highpassHz = 18) => {
      const el = getDeck(idx)
      const masterVol = usePlayerStore.getState().volume
      if (mixerAttachedRef.current) {
        if (el) el.volume = masterVol
        setDeckMixParams(idx, gain, highpassHz)
      } else if (el) {
        el.volume = Math.max(0, Math.min(1, masterVol * gain))
      }
    },
    [getDeck],
  )

  const ensureMixerReady = useCallback(() => {
    if (mixerAttachedRef.current) {
      void resumeAudioContext()
      return true
    }
    const a0 = deck0Ref.current
    const a1 = deck1Ref.current
    if (!a0 || !a1) return false
    mixerAttachedRef.current = attachDualAudioMixer(a0, a1, activeDeckRef.current)
    if (mixerAttachedRef.current) {
      void resumeAudioContext()
    }
    return mixerAttachedRef.current
  }, [])

  const attemptRecoverOrAdvance = useCallback(
    async (deckIdx: 0 | 1, audio: HTMLAudioElement | null) => {
      if (hifiEngineKeyRef.current !== 'webview' || deckIdx !== activeDeckRef.current) return
      const state = usePlayerStore.getState()
      if (!state.isPlaying || !state.currentSong || !state.audioUrl || state.isLoadingUrl) return
      if (recoveringRef.current) return

      const songId = state.currentSong.id
      const resumeSec = state.pendingSeekTime ??
        (audio && Number.isFinite(audio.currentTime) ? audio.currentTime : state.currentTime)

      if (
        songId > 0 &&
        (recoveryAttemptRef.current.songId !== songId || recoveryAttemptRef.current.attempts < 1)
      ) {
        recoveryAttemptRef.current = {
          songId,
          attempts:
            recoveryAttemptRef.current.songId === songId
              ? recoveryAttemptRef.current.attempts + 1
              : 1,
        }
        recoveringRef.current = true
        try {
          const recovered = await state.recoverCurrentTrackUrl(resumeSec)
          if (recovered) return
        } finally {
          recoveringRef.current = false
        }
      }

      const latest = usePlayerStore.getState()
      if (hifiEngineKeyRef.current !== 'webview' || latest.trackEpoch !== state.trackEpoch || latest.isLoadingUrl ||
          latest.currentSong?.id !== songId || !latest.isPlaying) return
      if (latest.sleepTimerMode === 'afterTrack') {
        latest.clearSleepTimer()
        latest.setIsPlaying(false)
      } else if (latest.queue.length > 1) {
        const maxSkips = Math.min(latest.queue.length, 8)
        const nextSkips = audioErrorSkipsRef.current + 1
        if (nextSkips < maxSkips) {
          audioErrorSkipsRef.current = nextSkips
          await latest.nextSong(true, nextSkips)
        } else {
          audioErrorSkipsRef.current = 0
          latest.setIsPlaying(false)
          usePlayerStore.setState({ errorMsg: '连续多首歌曲播放失败，已停止自动切歌' })
        }
      } else {
        audioErrorSkipsRef.current = 0
        latest.setIsPlaying(false)
        usePlayerStore.setState({ errorMsg: '播放失败，请重试或切换音质' })
      }
    },
    [],
  )

  const safePlayElement = useCallback(
    (el: HTMLAudioElement, deckIdx: 0 | 1) => {
      const epoch = loadedEpochRef.current
      void resumeAudioContext()
      el.play().catch((err: unknown) => {
        const name = (err as { name?: string } | null)?.name
        if (name === 'AbortError' || epoch !== loadedEpochRef.current || hifiEngineKeyRef.current !== 'webview') return
        if (deckIdx !== activeDeckRef.current || !usePlayerStore.getState().isPlaying) return
        if (recoveringRef.current) return
        if (name === 'NotAllowedError') {
          audioErrorSkipsRef.current = 0
          usePlayerStore.getState().setIsPlaying(false)
          showToastMessage('浏览器拦截了自动播放，点击播放按钮继续')
          return
        }
        void attemptRecoverOrAdvance(deckIdx, el)
      })
    },
    [attemptRecoverOrAdvance],
  )

  const abortCrossfade = useCallback(
    () => {
      clearMixTimers()
      clearPauseFadeTimer()
      cancelMixAutomation(0)
      cancelMixAutomation(1)
      const activeIdx = activeDeckRef.current
      const otherIdx: 0 | 1 = activeIdx === 0 ? 1 : 0
      setDeckSource(otherIdx, null)
      applyDeckMix(otherIdx, 0, 18)
      if (mixSessionRef.current) {
        applyDeckMix(activeIdx, 1, 18)
        const activeEl = getDeck(activeIdx)
        if (activeEl && Number.isFinite(activeEl.duration) && activeEl.duration > 0) {
          setDuration(activeEl.duration)
        }
        mixSessionRef.current = null
        setIsAutomixing(false)
      }
      preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
      lowEnergySinceRef.current = 0
    },
    [applyDeckMix, clearMixTimers, clearPauseFadeTimer, getDeck, setDeckSource, setDuration, setIsAutomixing],
  )

  useEffect(() => {
    void window.electronAPI?.setPowerSaveBlocker?.(isPlaying)
    if (!isPlaying) {
      const state = usePlayerStore.getState()
      if (state.currentSong && state.currentSong.id > 0 && state.pendingSeekTime === null && !state.seekTarget) {
        saveLastPosition(state.currentSong.id, state.currentTime)
        lastSavedPosRef.current = { songId: state.currentSong.id, time: state.currentTime }
      }
    }
  }, [isPlaying])

  useEffect(() => {
    if (isHifiEngine) return hifi.subscribe()
  }, [isHifiEngine, hifi])

  useEffect(() => {
    if (isHifiEngine) hifi.clearPreload()
  }, [hifi, isHifiEngine, automixEnabled, queue, currentIndex, playMode, sleepTimerMode, inListenTogetherRoom])

  useEffect(() => {
    setAudioOutputDevice(outputDeviceId)
    const targetId = outputDeviceId || ''
    for (const el of [deck0Ref.current, deck1Ref.current]) {
      const sinkEl = el as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null
      if (sinkEl && typeof sinkEl.setSinkId === 'function') {
        void sinkEl.setSinkId(targetId).catch(() => {})
      }
    }
  }, [outputDeviceId])

  useEffect(() => {
    const flushPosition = () => {
      const state = usePlayerStore.getState()
      if (state.currentSong && state.currentSong.id > 0) {
        if (!state.isLoadingUrl && state.audioUrl) {
          saveLastPlaying(state.isPlaying)
        }
        if (state.pendingSeekTime === null && !state.seekTarget) {
          saveLastPosition(state.currentSong.id, state.currentTime)
          lastSavedPosRef.current = { songId: state.currentSong.id, time: state.currentTime }
        }
      }
    }
    const handlePageHide = () => {
      flushPosition()
      reports.finish()
    }
    registerAudioDecks(deck0Ref.current, deck1Ref.current, activeDeckRef.current)
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('beforeunload', flushPosition)
    return () => {
      flushPosition()
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('beforeunload', flushPosition)
      reports.finish()
      registerAudioDecks(null, null, 0)
      loadedEpochRef.current = -1
      clearMixTimers()
      clearPauseFadeTimer()
      clearStallTimer()
      setPlaybackActive(false)
      void window.electronAPI?.setPowerSaveBlocker?.(false)
    }
  }, [clearMixTimers, clearPauseFadeTimer, clearStallTimer, reports])

  useEffect(() => {
    if (isHifiEngine) {
      void window.electronAPI?.hifiSetVolume?.(volume)
      return
    }
    const activeIdx = activeDeckRef.current
    const otherIdx: 0 | 1 = activeIdx === 0 ? 1 : 0
    const session = mixSessionRef.current
    if (session && !mixerAttachedRef.current) {
      const p = Math.min(
        1,
        Math.max(0, (performance.now() - session.startedAt) / session.durationMs),
      )
      const gainActive =
        activeIdx === session.incomingDeck
          ? Math.sin(p * Math.PI * 0.5)
          : Math.cos(p * Math.PI * 0.5)
      const gainOther =
        otherIdx === session.incomingDeck
          ? Math.sin(p * Math.PI * 0.5)
          : Math.cos(p * Math.PI * 0.5)
      applyDeckMix(activeIdx, gainActive, 18)
      applyDeckMix(otherIdx, gainOther, 18)
    } else {
      const a0 = deck0Ref.current
      const a1 = deck1Ref.current
      if (a0) a0.volume = volume
      if (a1) a1.volume = volume
    }
  }, [volume, applyDeckMix, isHifiEngine])

  useEffect(() => {
    if (!seekTarget) return
    abortCrossfade()
    if (isHifiEngine) {
      if (Number.isFinite(seekTarget.time)) hifi.seek(Math.max(0, seekTarget.time))
      clearSeekTarget()
      return
    }
    if (hifiEngineKeyRef.current !== 'webview') {
      clearSeekTarget()
      return
    }
    const audio = getDeck(activeDeckRef.current)
    if (audio && Number.isFinite(seekTarget.time)) {
      audio.currentTime = seekTarget.time
      reports.anchor(seekTarget.time)
      notifyAudioClockSeek(seekTarget.time)
    }
    clearSeekTarget()
  }, [seekTarget, clearSeekTarget, abortCrossfade, getDeck, reports, isHifiEngine, hifi])

  useEffect(() => {
    const slot = preparedRef.current
    if (slot.status === 'idle' || isMixCurrent(slot)) return
    if (mixSessionRef.current) {
      abortCrossfade()
    } else {
      setDeckSource(activeDeckRef.current === 0 ? 1 : 0, null)
      preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
      lowEnergySinceRef.current = 0
    }
  }, [
    automixEnabled,
    inListenTogetherRoom,
    playMode,
    queue,
    currentIndex,
    abortCrossfade,
    setDeckSource,
    sleepTimerMode,
    isLoadingUrl,
  ])

  useEffect(() => {
    const activeIdx = activeDeckRef.current
    const activeEl = getDeck(activeIdx)
    const prevEngineKey = hifiEngineKeyRef.current
    const engineChanged = Boolean(prevEngineKey) && prevEngineKey !== hifiEngineKey

    if (isHifiEngine) {
      hifiEngineKeyRef.current = hifiEngineKey
      setPlaybackActive(isPlaying, false)
      const reload = engineChanged || loadedEpochRef.current !== trackEpoch
      if (reload) {
        loadedEpochRef.current = trackEpoch
        clearStallTimer()
        abortCrossfade()
        if (audioUrl && loadedDeckUrlRef.current[activeIdx] === audioUrl) activeEl?.pause()
        else setDeckSource(activeIdx, null)
      }
      hifi.sync(reload)
      return
    }

    if (!activeEl) return

    if (engineChanged || loadedEpochRef.current !== trackEpoch) {
      const load = () => {
        const state = usePlayerStore.getState()
        if (state.trackEpoch !== trackEpoch || state.audioUrl !== audioUrl) return
        hifiEngineKeyRef.current = 'webview'
        loadedEpochRef.current = trackEpoch
        const resumeAt = state.pendingSeekTime ?? (engineChanged ? state.currentTime : 0)
        reports.select(audioUrl ? state.currentSong : null, resumeAt)
        clearStallTimer()
        abortCrossfade()
        setActiveAudioDeck(activeIdx)
        const reuse = engineChanged && audioUrl && loadedDeckUrlRef.current[activeIdx] === audioUrl &&
          !activeEl.error && activeEl.readyState >= HTMLMediaElement.HAVE_METADATA
        if (reuse) {
          activeEl.currentTime = Math.min(resumeAt, activeEl.duration || resumeAt)
          if (state.pendingSeekTime !== null) clearPendingSeek()
          setDuration(activeEl.duration)
        } else {
          if (audioUrl && resumeAt > 0) usePlayerStore.setState({ pendingSeekTime: resumeAt })
          setDeckSource(activeIdx, audioUrl)
        }
        notifyAudioClockSeek(resumeAt)
        setPlaybackActive(state.isPlaying)
        if (audioUrl && state.isPlaying) ensureMixerReady()
        applyDeckMix(activeIdx, 1, 18)
        if (audioUrl && state.isPlaying && (reuse || !resumeAt)) safePlayElement(activeEl, activeIdx)
      }
      if (!engineChanged) return load()

      hifiEngineKeyRef.current = 'restoring'
      let cancelled = false
      void hifi.whenStopped().then(() => {
        if (!cancelled) load()
      })
      return () => { cancelled = true }
    }
    setPlaybackActive(isPlaying)

    if (!audioUrl) {
      clearStallTimer()
      clearPauseFadeTimer()
      activeEl.pause()
      return
    }

    if (isPlaying) {
      if (activeEl.ended) reports.select(usePlayerStore.getState().currentSong, 0)
      const wasFadingOut = pauseFadeTimerRef.current !== null
      clearPauseFadeTimer()
      ensureMixerReady()
      if (!mixSessionRef.current) {
        if (fadeOnPause && (activeEl.paused || wasFadingOut)) {
          const ramped = rampDeckGain(activeIdx, 1, 150, activeEl.paused ? 0 : undefined)
          if (!ramped) applyDeckMix(activeIdx, 1, 18)
        } else {
          applyDeckMix(activeIdx, 1, 18)
        }
      }
      if (activeEl.paused) {
        safePlayElement(activeEl, activeIdx)
      }
    } else {
      clearStallTimer()
      clearPauseFadeTimer()
      if (mixSessionRef.current) {
        abortCrossfade()
        activeEl.pause()
        return
      }
      if (fadeOnPause && !activeEl.paused && rampDeckGain(activeIdx, 0, 150)) {
        const expectedEpoch = trackEpoch
        pauseFadeTimerRef.current = window.setTimeout(() => {
          pauseFadeTimerRef.current = null
          if (loadedEpochRef.current !== expectedEpoch) return
          if (usePlayerStore.getState().isPlaying) return
          const el = getDeck(activeDeckRef.current)
          el?.pause()
        }, 155)
      } else {
        activeEl.pause()
      }
    }
  }, [
    trackEpoch,
    audioUrl,
    isPlaying,
    fadeOnPause,
    isHifiEngine,
    hifiEngineKey,
    abortCrossfade,
    applyDeckMix,
    clearPauseFadeTimer,
    clearPendingSeek,
    clearStallTimer,
    ensureMixerReady,
    getDeck,
    reports,
    safePlayElement,
    setDeckSource,
    setDuration,
    hifi,
  ])

  useEffect(() => {
    const songId = currentSong?.id ?? 0
    if (recoveryAttemptRef.current.songId !== songId) {
      recoveryAttemptRef.current = { songId, attempts: 0 }
    }
  }, [currentSong?.id])

  const completeHandoverNow = useCallback(
    (session: MixSession, incomingEl: HTMLAudioElement) => {
      if (!session.handedOver) {
        if (!isMixCurrent(preparedRef.current) || !usePlayerStore.getState().isPlaying) {
          abortCrossfade()
          return
        }
        const outgoingEl = getDeck(session.outgoingDeck)
        if (outgoingEl) reports.sample(outgoingEl)
        reports.finish()
        reports.select(session.prepared.song, incomingEl.currentTime)
        session.handedOver = true
        activeDeckRef.current = session.incomingDeck
        setActiveAudioDeck(session.incomingDeck)
        notifyAudioClockSeek(incomingEl.currentTime)
        setDuration(Number.isFinite(incomingEl.duration) ? incomingEl.duration : 0)
        preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
        commitAutoMixTrack(session.prepared, incomingEl.currentTime)
      }
    },
    [abortCrossfade, commitAutoMixTrack, getDeck, reports, setDuration],
  )

  const startMixTransition = useCallback(
    async (prepared: PreparedSongPayload, remainingSec: number) => {
      if (mixSessionRef.current || !isMixCurrent(preparedRef.current)) return
      const outgoingDeck = activeDeckRef.current
      const incomingDeck: 0 | 1 = outgoingDeck === 0 ? 1 : 0
      const outgoingEl = getDeck(outgoingDeck)
      const incomingEl = getDeck(incomingDeck)
      if (!outgoingEl || !incomingEl || loadedDeckUrlRef.current[incomingDeck] !== prepared.url) {
        return
      }

      ensureMixerReady()
      void resumeAudioContext()
      const plan = preparedRef.current.plan
      const plannedDur = plan ? plan.durationSec : remainingSec - 0.15
      const mixDurationSec = Math.min(8.2, Math.max(1.2, Math.min(plannedDur, remainingSec - 0.15)))

      const incomingStart =
        plan && plan.incomingStartSec > 0 && Number.isFinite(incomingEl.duration) && incomingEl.duration > plan.incomingStartSec + 4
          ? plan.incomingStartSec
          : 0
      incomingEl.currentTime = incomingStart
      applyDeckMix(incomingDeck, 0, 200)

      const session: MixSession = {
        outgoingDeck,
        incomingDeck,
        startedAt: performance.now(),
        durationMs: mixDurationSec * 1000,
        handedOver: false,
        prepared,
      }
      mixSessionRef.current = session
      setIsAutomixing(true)

      try {
        await incomingEl.play()
      } catch {
        if (mixSessionRef.current !== session) return
        mixSessionRef.current = null
        setIsAutomixing(false)
        setDeckSource(incomingDeck, null)
        applyDeckMix(outgoingDeck, 1, 18)
        preparedRef.current = { forEpoch: loadedEpochRef.current, payload: null, status: 'failed' }
        return
      }

      if (mixSessionRef.current !== session) {
        return
      }

      const scheduled =
        mixerAttachedRef.current &&
        scheduleMixAutomation(outgoingDeck, incomingDeck, mixDurationSec)

      if (!scheduled) {
        mixFallbackIntervalRef.current = window.setInterval(() => {
          if (mixSessionRef.current !== session) return
          const p = Math.min(
            1,
            Math.max(0, (performance.now() - session.startedAt) / session.durationMs),
          )
          const gainOut = Math.cos(p * Math.PI * 0.5)
          const gainIn = Math.sin(p * Math.PI * 0.5)
          const outHpProgress = Math.max(0, Math.min(1, (p - 0.2) / 0.65))
          const hpOut = 18 + Math.pow(outHpProgress, 1.4) * 220
          const inHpProgress = Math.max(0, Math.min(1, (p - 0.1) / 0.55))
          const hpIn = 200 - Math.pow(inHpProgress, 0.85) * 182
          applyDeckMix(outgoingDeck, gainOut, hpOut)
          applyDeckMix(incomingDeck, gainIn, hpIn)
        }, 50)
      }

      mixHandoverTimerRef.current = window.setTimeout(() => {
        mixHandoverTimerRef.current = null
        if (mixSessionRef.current !== session) return
        if (!session.handedOver) {
          completeHandoverNow(session, incomingEl)
        }
      }, Math.round(session.durationMs * 0.52))

      mixFinishTimerRef.current = window.setTimeout(() => {
        mixFinishTimerRef.current = null
        if (mixSessionRef.current !== session) return
        if (!session.handedOver) {
          completeHandoverNow(session, incomingEl)
          if (!session.handedOver) return
        }
        clearMixTimers()
        cancelMixAutomation(outgoingDeck)
        cancelMixAutomation(incomingDeck)
        applyDeckMix(incomingDeck, 1, 18)
        applyDeckMix(outgoingDeck, 0, 18)
        setDeckSource(outgoingDeck, null)
        mixSessionRef.current = null
        setIsAutomixing(false)
      }, Math.round(session.durationMs))
    },
    [
      applyDeckMix,
      clearMixTimers,
      completeHandoverNow,
      ensureMixerReady,
      getDeck,
      setDeckSource,
      setIsAutomixing,
    ],
  )

  const handleDeckLoadedMetadata = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (hifiEngineKeyRef.current !== 'webview') return
    const state = usePlayerStore.getState()
    const curFx = useAudioFxStore.getState().mode
    audio.playbackRate = curFx === 'off' ? state.playbackRate : getAudioFxRate(curFx)
    if (deckIdx !== activeDeckRef.current) return
    setDuration(audio.duration)
    if (state.pendingSeekTime !== null && Number.isFinite(state.pendingSeekTime)) {
      const targetTime = Math.min(state.pendingSeekTime, audio.duration || state.pendingSeekTime)
      audio.currentTime = targetTime
      setCurrentTime(targetTime)
      if (state.currentSong && state.currentSong.id > 0) {
        saveLastPosition(state.currentSong.id, targetTime)
        lastSavedPosRef.current = { songId: state.currentSong.id, time: targetTime }
      }
      reports.anchor(targetTime)
      notifyAudioClockSeek(targetTime)
      clearPendingSeek()
    }
    if (
      loadedEpochRef.current === state.trackEpoch &&
      state.audioUrl &&
      state.isPlaying &&
      audio.paused &&
      pauseFadeTimerRef.current === null
    ) {
      safePlayElement(audio, deckIdx)
    }
  }

  const handleDeckPlaying = (deckIdx: 0 | 1) => {
    const state = usePlayerStore.getState()
    if (hifiEngineKeyRef.current === 'webview' && deckIdx === activeDeckRef.current &&
        loadedEpochRef.current === state.trackEpoch) state.markPlayed()
  }

  const handleDeckCanPlay = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (hifiEngineKeyRef.current !== 'webview' || deckIdx !== activeDeckRef.current) return
    const state = usePlayerStore.getState()
    if (
      loadedEpochRef.current !== state.trackEpoch ||
      !state.audioUrl ||
      state.isLoadingUrl ||
      state.pendingSeekTime !== null ||
      recoveringRef.current ||
      pauseFadeTimerRef.current !== null ||
      !state.isPlaying ||
      !audio.paused
    ) {
      return
    }
    safePlayElement(audio, deckIdx)
  }

  const handleDeckTimeUpdate = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (hifiEngineKeyRef.current !== 'webview' || deckIdx !== activeDeckRef.current) return
    const state = usePlayerStore.getState()
    if (loadedEpochRef.current !== state.trackEpoch || !state.audioUrl || state.pendingSeekTime !== null || state.seekTarget) return
    clearStallTimer()
    if (state.isPlaying && !audio.paused && audio.currentTime > 0.5) {
      audioErrorSkipsRef.current = 0
    }
    setCurrentTime(audio.currentTime)
    if (!audio.seeking && state.currentSong && state.currentSong.id > 0) {
      const last = lastSavedPosRef.current
      if (last.songId !== state.currentSong.id || Math.abs(audio.currentTime - last.time) >= 2.5) {
        saveLastPosition(state.currentSong.id, audio.currentTime)
        lastSavedPosRef.current = { songId: state.currentSong.id, time: audio.currentTime }
      }
    }
    reports.sample(audio)

    const epochAtCall = trackEpoch
    if (
      !canAutoMix(state) ||
      useListenTogetherStore.getState().inRoom ||
      mixSessionRef.current ||
      !state.isPlaying
    ) {
      return
    }

    const dur = audio.duration
    if (!Number.isFinite(dur) || dur < 24) return
    const remaining = dur - audio.currentTime

    if (
      remaining <= 16 &&
      remaining > 1 &&
      (preparedRef.current.forEpoch !== epochAtCall || preparedRef.current.status === 'idle')
    ) {
      const nextCandidate = pickNextQueueSong()
      if (nextCandidate) {
        const slot: PreparedSlot = { forEpoch: epochAtCall, candidateId: nextCandidate.id, payload: null, status: 'loading' }
        preparedRef.current = slot
        const curSongId = usePlayerStore.getState().currentSong?.id ?? 0
        const featuresPromise =
          curSongId > 0 && nextCandidate.id > 0
            ? getSongFeatures([curSongId, nextCandidate.id]).catch(() => [])
            : Promise.resolve([])
        void Promise.all([prepareSongPayload(nextCandidate), featuresPromise]).then(([payload, features]) => {
          if (
            loadedEpochRef.current !== epochAtCall ||
            preparedRef.current !== slot ||
            !isMixCurrent(slot) ||
            activeDeckRef.current !== deckIdx
          ) {
            return
          }
          if (!payload) {
            preparedRef.current = { forEpoch: epochAtCall, payload: null, status: 'failed' }
            return
          }
          const fromFeat = features.find((f) => f.songId === curSongId)
          const toFeat = features.find((f) => f.songId === nextCandidate.id)
          const plan = fromFeat && toFeat ? planSmartAutoMix(fromFeat, toFeat) : undefined
          const idleIdx: 0 | 1 = deckIdx === 0 ? 1 : 0
          setDeckSource(idleIdx, payload.url)
          applyDeckMix(idleIdx, 0, 200)
          preparedRef.current = { ...slot, payload, plan, status: 'ready' }
        })
      } else {
        preparedRef.current = { forEpoch: epochAtCall, payload: null, status: 'failed' }
      }
    }

    const triggerSec = preparedRef.current.plan?.triggerBeforeEndSec ?? 7.5
    if (
      remaining <= Math.max(10.5, triggerSec + 2.5) &&
      remaining > 0.4 &&
      preparedRef.current.forEpoch === epochAtCall &&
      preparedRef.current.status === 'ready' &&
      preparedRef.current.payload
    ) {
      const idleIdx: 0 | 1 = deckIdx === 0 ? 1 : 0
      const idleEl = getDeck(idleIdx)
      if (!idleEl || idleEl.readyState < 2) return

      if (remaining <= triggerSec) {
        lowEnergySinceRef.current = 0
        void startMixTransition(preparedRef.current.payload, remaining)
      } else {
        const energy = getOutputEnergy()
        if (energy < 0.13) {
          const now = performance.now()
          if (lowEnergySinceRef.current === 0) {
            lowEnergySinceRef.current = now
          } else if (now - lowEnergySinceRef.current >= 320) {
            lowEnergySinceRef.current = 0
            void startMixTransition(preparedRef.current.payload, remaining)
          }
        } else {
          lowEnergySinceRef.current = 0
        }
      }
    }
  }

  const handleDeckEnded = (deckIdx: 0 | 1) => {
    if (hifiEngineKeyRef.current !== 'webview' || loadedEpochRef.current !== usePlayerStore.getState().trackEpoch) return
    const session = mixSessionRef.current
    if (session && deckIdx === session.outgoingDeck) {
      clearMixTimers()
      cancelMixAutomation(session.outgoingDeck)
      cancelMixAutomation(session.incomingDeck)
      if (!session.handedOver) {
        const incomingEl = getDeck(session.incomingDeck)
        if (incomingEl) {
          completeHandoverNow(session, incomingEl)
        }
      }
      if (session.handedOver) {
        applyDeckMix(session.incomingDeck, 1, 18)
        applyDeckMix(session.outgoingDeck, 0, 18)
        setDeckSource(session.outgoingDeck, null)
        mixSessionRef.current = null
        setIsAutomixing(false)
        return
      }
    }
    if (deckIdx !== activeDeckRef.current) return

    clearStallTimer()
    const endedSong = usePlayerStore.getState().currentSong
    if (endedSong && endedSong.id > 0) {
      saveLastPosition(endedSong.id, 0)
      lastSavedPosRef.current = { songId: endedSong.id, time: 0 }
    }
    const activeEl = getDeck(deckIdx)
    if (activeEl) reports.sample(activeEl)
    reports.finish()
    if (usePlayerStore.getState().sleepTimerMode === 'afterTrack') {
      clearSleepTimer()
      setIsPlaying(false)
      showToastMessage('本首播完定时关闭已生效，已暂停播放')
      return
    }
    const ltState = useListenTogetherStore.getState()
    if (ltState.inRoom && ltState.roomMode === 'multi') {
      ltState.onMultiTrackEnded?.()
      return
    }
    if (playMode === 'loop' && !usePlayerStore.getState().queuedNext && activeEl) {
      reports.select(currentSong, 0)
      activeEl.currentTime = 0
      safePlayElement(activeEl, deckIdx)
    } else {
      audioErrorSkipsRef.current = 0
      void nextSong(true)
    }
  }

  const handleDeckError = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (hifiEngineKeyRef.current !== 'webview' || !loadedDeckUrlRef.current[deckIdx]) return
    const session = mixSessionRef.current
    if (session && deckIdx === session.incomingDeck && !session.handedOver) {
      abortCrossfade()
      return
    }
    if (deckIdx !== activeDeckRef.current) return
    clearStallTimer()
    void attemptRecoverOrAdvance(deckIdx, audio)
  }

  const handleDeckStalled = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (hifiEngineKeyRef.current !== 'webview' || deckIdx !== activeDeckRef.current || !loadedDeckUrlRef.current[deckIdx]) return
    const state = usePlayerStore.getState()
    if (!state.isPlaying || !state.currentSong) return
    if (stallTimerRef.current !== null) return

    const stalledAtTime = audio.currentTime
    const stalledEpoch = loadedEpochRef.current
    const stalledSongId = state.currentSong.id

    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null
      if (deckIdx !== activeDeckRef.current) return
      if (loadedEpochRef.current !== stalledEpoch) return
      const latest = usePlayerStore.getState()
      if (!latest.isPlaying || latest.currentSong?.id !== stalledSongId) return
      const currentEl = getDeck(deckIdx)
      if (!currentEl || currentEl.paused) return
      if (Math.abs(currentEl.currentTime - stalledAtTime) < 0.25 && currentEl.readyState < 3) {
        void attemptRecoverOrAdvance(deckIdx, currentEl)
      }
    }, 5000)
  }

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    usePlayerStore.getState().seekManually(Number(e.target.value))
  }

  useEffect(() => {
    const effectiveRate = fxMode === 'off' ? playbackRate : getAudioFxRate(fxMode)
    const preserve = fxMode === 'off'
    for (const el of [deck0Ref.current, deck1Ref.current]) {
      if (!el) continue
      const pitched = el as HTMLAudioElement & {
        preservesPitch?: boolean
        mozPreservesPitch?: boolean
        webkitPreservesPitch?: boolean
      }
      if ('preservesPitch' in pitched) pitched.preservesPitch = preserve
      if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = preserve
      if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = preserve
      el.playbackRate = effectiveRate
    }
    if (isHifiEngine) {
      const s = usePlayerStore.getState()
      setExternalPlaybackClock(s.currentTime, s.isPlaying, getAudioFxRate(fxMode))
    }
  }, [playbackRate, fxMode, isHifiEngine])

  useEffect(() => {
    if (sleepTimerMode !== 'countdown' || !sleepTimerEndAt) return
    const remain = sleepTimerEndAt - Date.now()
    if (remain <= 0) {
      clearSleepTimer()
      setIsPlaying(false)
      showToastMessage('定时关闭已生效，已暂停播放')
      return
    }
    const timer = window.setTimeout(() => {
      clearSleepTimer()
      setIsPlaying(false)
      showToastMessage('定时关闭已生效，已暂停播放')
    }, remain)
    return () => window.clearTimeout(timer)
  }, [sleepTimerMode, sleepTimerEndAt, clearSleepTimer, setIsPlaying])

  return {
    deck0Ref,
    deck1Ref,
    handleDeckLoadedMetadata,
    handleDeckPlaying,
    handleDeckCanPlay,
    handleDeckTimeUpdate,
    handleDeckEnded,
    handleDeckError,
    handleDeckStalled,
    handleSeek,
  }
}
