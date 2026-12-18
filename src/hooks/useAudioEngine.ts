import { useCallback, useEffect, useRef } from 'react'
import { reportPlayStart, scrobblePlayRecord } from '../api/netease'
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
  setPlaybackActive,
} from '../core/audioReactive'
import { useAudioPrefsStore } from '../store/audioPrefsStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore, type PreparedSongPayload } from '../store/playerStore'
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
  payload: PreparedSongPayload | null
  status: 'idle' | 'loading' | 'ready' | 'failed'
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
  const recoveryAttemptRef = useRef<{ songId: number; attempts: number }>({
    songId: 0,
    attempts: 0,
  })
  const preparedRef = useRef<PreparedSlot>({ forEpoch: -1, payload: null, status: 'idle' })
  const lowEnergySinceRef = useRef(0)
  const scrobbleStateRef = useRef<{
    songId: number
    startReported: boolean
    endReported: boolean
  }>({
    songId: 0,
    startReported: false,
    endReported: false,
  })

  const queue = usePlayerStore((s) => s.queue)
  const currentIndex = usePlayerStore((s) => s.currentIndex)
  const currentSong = usePlayerStore((s) => s.currentSong)
  const audioUrl = usePlayerStore((s) => s.audioUrl)
  const trackEpoch = usePlayerStore((s) => s.trackEpoch)
  const automixEnabled = usePlayerStore((s) => s.automixEnabled)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const volume = usePlayerStore((s) => s.volume)
  const playbackRate = usePlayerStore((s) => s.playbackRate)
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode)
  const sleepTimerEndAt = usePlayerStore((s) => s.sleepTimerEndAt)
  const playMode = usePlayerStore((s) => s.playMode)
  const seekTarget = usePlayerStore((s) => s.seekTarget)
  const outputDeviceId = useAudioPrefsStore((s) => s.outputDeviceId)
  const fadeOnPause = useAudioPrefsStore((s) => s.fadeOnPause)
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
      el.playbackRate = usePlayerStore.getState().playbackRate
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
      if (deckIdx !== activeDeckRef.current) return
      const state = usePlayerStore.getState()
      if (!state.isPlaying || !state.currentSong || !state.audioUrl) return
      if (recoveringRef.current) return

      const songId = state.currentSong.id
      const resumeSec =
        audio && Number.isFinite(audio.currentTime) ? audio.currentTime : state.currentTime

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
      if (latest.currentSong?.id !== songId || !latest.isPlaying) return
      if (latest.queue.length > 1) {
        await latest.nextSong(true)
      } else {
        latest.setIsPlaying(false)
      }
    },
    [],
  )

  const safePlayElement = useCallback(
    (el: HTMLAudioElement, deckIdx: 0 | 1) => {
      void resumeAudioContext()
      el.play().catch((err: unknown) => {
        const name = (err as { name?: string } | null)?.name
        if (name === 'AbortError') return
        if (deckIdx !== activeDeckRef.current || !usePlayerStore.getState().isPlaying) return
        if (recoveringRef.current) return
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
    setPlaybackActive(isPlaying)
    if (isPlaying) {
      void resumeAudioContext()
    }
    void window.electronAPI?.setPowerSaveBlocker?.(isPlaying)
  }, [isPlaying])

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
    registerAudioDecks(deck0Ref.current, deck1Ref.current, activeDeckRef.current)
    return () => {
      clearMixTimers()
      clearPauseFadeTimer()
      clearStallTimer()
      setPlaybackActive(false)
      void window.electronAPI?.setPowerSaveBlocker?.(false)
    }
  }, [clearMixTimers, clearPauseFadeTimer, clearStallTimer])

  useEffect(() => {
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
  }, [volume, applyDeckMix])

  useEffect(() => {
    if (!seekTarget) return
    abortCrossfade()
    const audio = getDeck(activeDeckRef.current)
    if (audio && Number.isFinite(seekTarget.time)) {
      audio.currentTime = seekTarget.time
      notifyAudioClockSeek(seekTarget.time)
    }
    clearSeekTarget()
  }, [seekTarget, clearSeekTarget, abortCrossfade, getDeck])

  useEffect(() => {
    if (
      !automixEnabled ||
      inListenTogetherRoom ||
      useListenTogetherStore.getState().inRoom ||
      playMode === 'loop' ||
      queue.length <= 1
    ) {
      if (mixSessionRef.current && !mixSessionRef.current.handedOver) {
        abortCrossfade()
      } else if (!mixSessionRef.current && preparedRef.current.status !== 'idle') {
        const idleIdx: 0 | 1 = activeDeckRef.current === 0 ? 1 : 0
        setDeckSource(idleIdx, null)
        preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
      }
      return
    }
    if (preparedRef.current.status === 'ready' && preparedRef.current.payload) {
      const preparedId = preparedRef.current.payload.song.id
      const stillInQueue = queue.some((s) => s.id === preparedId)
      const expectedNext =
        playMode === 'sequence' && currentIndex >= 0
          ? queue[(currentIndex + 1) % queue.length]
          : null
      if (!stillInQueue || (expectedNext && expectedNext.id !== preparedId)) {
        const idleIdx: 0 | 1 = activeDeckRef.current === 0 ? 1 : 0
        setDeckSource(idleIdx, null)
        preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
      }
    }
  }, [
    automixEnabled,
    inListenTogetherRoom,
    playMode,
    queue,
    currentIndex,
    abortCrossfade,
    setDeckSource,
  ])

  useEffect(() => {
    const activeIdx = activeDeckRef.current
    const activeEl = getDeck(activeIdx)
    if (!activeEl) return

    if (loadedEpochRef.current !== trackEpoch) {
      clearStallTimer()
      clearPauseFadeTimer()
      abortCrossfade()
      loadedEpochRef.current = trackEpoch
      setDeckSource(activeIdx, audioUrl)
      setActiveAudioDeck(activeIdx)
      notifyAudioClockSeek(usePlayerStore.getState().currentTime)
      applyDeckMix(activeIdx, 1, 18)

      if (audioUrl && isPlaying) {
        ensureMixerReady()
        applyDeckMix(activeIdx, 1, 18)
        safePlayElement(activeEl, activeIdx)
      }
      return
    }

    if (!audioUrl) {
      clearStallTimer()
      clearPauseFadeTimer()
      activeEl.pause()
      return
    }

    if (isPlaying) {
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
    abortCrossfade,
    applyDeckMix,
    clearPauseFadeTimer,
    clearStallTimer,
    ensureMixerReady,
    getDeck,
    safePlayElement,
    setDeckSource,
  ])

  useEffect(() => {
    const songId = currentSong?.id ?? 0
    if (scrobbleStateRef.current.songId !== songId) {
      scrobbleStateRef.current = { songId, startReported: false, endReported: false }
    }
    if (recoveryAttemptRef.current.songId !== songId) {
      recoveryAttemptRef.current = { songId, attempts: 0 }
    }
  }, [currentSong?.id])

  const syncPlayReports = useCallback(
    (song: typeof currentSong, audio: HTMLAudioElement | null, onFinish = false) => {
      if (!song || song.id < 0 || !audio) return
      if (scrobbleStateRef.current.songId !== song.id) {
        scrobbleStateRef.current = { songId: song.id, startReported: false, endReported: false }
      }
      const albumId = song.al?.id ?? song.album?.id
      const sourceId = albumId ? String(albumId) : ''

      if (!scrobbleStateRef.current.startReported && audio.currentTime >= 1) {
        scrobbleStateRef.current.startReported = true
        void reportPlayStart(song.id, sourceId).catch(() => {})
      }

      if (scrobbleStateRef.current.endReported) return
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0
      const threshold = onFinish ? 4 : dur > 0 ? Math.min(12, dur * 0.45) : 12
      if (audio.currentTime < threshold) return
      scrobbleStateRef.current.endReported = true
      void scrobblePlayRecord(
        song.id,
        sourceId,
        Math.max(15, Math.round(dur || audio.currentTime)),
      ).catch(() => {})
    },
    [],
  )

  const completeHandoverNow = useCallback(
    (session: MixSession, incomingEl: HTMLAudioElement) => {
      if (!session.handedOver) {
        const outgoingEl = getDeck(session.outgoingDeck)
        syncPlayReports(usePlayerStore.getState().currentSong, outgoingEl, true)
        session.handedOver = true
        activeDeckRef.current = session.incomingDeck
        setActiveAudioDeck(session.incomingDeck)
        notifyAudioClockSeek(incomingEl.currentTime)
        setDuration(Number.isFinite(incomingEl.duration) ? incomingEl.duration : 0)
        preparedRef.current = { forEpoch: -1, payload: null, status: 'idle' }
        const incomingSong = session.prepared.song
        const albumId = incomingSong.al?.id ?? incomingSong.album?.id
        scrobbleStateRef.current = {
          songId: incomingSong.id,
          startReported: true,
          endReported: false,
        }
        void reportPlayStart(incomingSong.id, albumId ? String(albumId) : '').catch(() => {})
        commitAutoMixTrack(session.prepared, incomingEl.currentTime)
      }
    },
    [commitAutoMixTrack, getDeck, setDuration, syncPlayReports],
  )

  const startMixTransition = useCallback(
    async (prepared: PreparedSongPayload, remainingSec: number) => {
      if (mixSessionRef.current) return
      const outgoingDeck = activeDeckRef.current
      const incomingDeck: 0 | 1 = outgoingDeck === 0 ? 1 : 0
      const outgoingEl = getDeck(outgoingDeck)
      const incomingEl = getDeck(incomingDeck)
      if (!outgoingEl || !incomingEl || loadedDeckUrlRef.current[incomingDeck] !== prepared.url) {
        return
      }

      ensureMixerReady()
      void resumeAudioContext()
      const mixDurationSec = Math.min(8.2, Math.max(2.0, remainingSec - 0.15))

      incomingEl.currentTime = 0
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
    const state = usePlayerStore.getState()
    audio.playbackRate = state.playbackRate
    if (deckIdx !== activeDeckRef.current) return
    setDuration(audio.duration)
    if (state.pendingSeekTime !== null && Number.isFinite(state.pendingSeekTime)) {
      const targetTime = Math.min(state.pendingSeekTime, audio.duration || state.pendingSeekTime)
      audio.currentTime = targetTime
      notifyAudioClockSeek(targetTime)
      clearPendingSeek()
      if (state.isPlaying) {
        safePlayElement(audio, deckIdx)
      }
    }
  }

  const handleDeckTimeUpdate = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (deckIdx !== activeDeckRef.current) return
    clearStallTimer()
    setCurrentTime(audio.currentTime)
    syncPlayReports(currentSong, audio, false)

    const epochAtCall = trackEpoch
    if (
      !automixEnabled ||
      useListenTogetherStore.getState().inRoom ||
      mixSessionRef.current ||
      !isPlaying ||
      playMode === 'loop' ||
      queue.length <= 1 ||
      !currentSong ||
      currentSong.id < 0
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
        preparedRef.current = { forEpoch: epochAtCall, payload: null, status: 'loading' }
        void prepareSongPayload(nextCandidate).then((payload) => {
          if (
            loadedEpochRef.current !== epochAtCall ||
            !usePlayerStore.getState().automixEnabled ||
            useListenTogetherStore.getState().inRoom ||
            activeDeckRef.current !== deckIdx
          ) {
            return
          }
          if (!payload) {
            preparedRef.current = { forEpoch: epochAtCall, payload: null, status: 'failed' }
            return
          }
          const idleIdx: 0 | 1 = deckIdx === 0 ? 1 : 0
          setDeckSource(idleIdx, payload.url)
          applyDeckMix(idleIdx, 0, 200)
          preparedRef.current = { forEpoch: epochAtCall, payload, status: 'ready' }
        })
      } else {
        preparedRef.current = { forEpoch: epochAtCall, payload: null, status: 'failed' }
      }
    }

    if (
      remaining <= 10.5 &&
      remaining > 0.4 &&
      preparedRef.current.forEpoch === epochAtCall &&
      preparedRef.current.status === 'ready' &&
      preparedRef.current.payload
    ) {
      const idleIdx: 0 | 1 = deckIdx === 0 ? 1 : 0
      const idleEl = getDeck(idleIdx)
      if (!idleEl || idleEl.readyState < 2) return

      if (remaining <= 7.5) {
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
      applyDeckMix(session.incomingDeck, 1, 18)
      applyDeckMix(session.outgoingDeck, 0, 18)
      setDeckSource(session.outgoingDeck, null)
      mixSessionRef.current = null
      setIsAutomixing(false)
      return
    }
    if (deckIdx !== activeDeckRef.current) return

    clearStallTimer()
    const activeEl = getDeck(deckIdx)
    syncPlayReports(currentSong, activeEl, true)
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
    if (playMode === 'loop' && activeEl) {
      scrobbleStateRef.current.startReported = false
      scrobbleStateRef.current.endReported = false
      activeEl.currentTime = 0
      safePlayElement(activeEl, deckIdx)
    } else {
      void nextSong(true)
    }
  }

  const handleDeckError = (deckIdx: 0 | 1, audio: HTMLAudioElement) => {
    if (!loadedDeckUrlRef.current[deckIdx]) return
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
    if (deckIdx !== activeDeckRef.current || !loadedDeckUrlRef.current[deckIdx]) return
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
    const t = Number(e.target.value)
    abortCrossfade()
    const activeEl = getDeck(activeDeckRef.current)
    if (activeEl) {
      activeEl.currentTime = t
    }
    notifyAudioClockSeek(t)
    setCurrentTime(t)
    usePlayerStore.getState().notifyManualSeek(t)
  }

  useEffect(() => {
    const a0 = deck0Ref.current
    const a1 = deck1Ref.current
    if (a0) a0.playbackRate = playbackRate
    if (a1) a1.playbackRate = playbackRate
  }, [playbackRate])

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
    handleDeckTimeUpdate,
    handleDeckEnded,
    handleDeckError,
    handleDeckStalled,
    handleSeek,
  }
}
