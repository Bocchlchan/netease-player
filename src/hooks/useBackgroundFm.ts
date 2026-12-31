import { useEffect, useState } from 'react'
import {
  getPersonalFm,
  getSongUrl,
  reportPlayStart,
  scrobblePlayRecord,
  trashFmSong,
} from '../api/netease'
import { createBackgroundFmController } from '../core/backgroundFm'
import {
  loadBackgroundFmDailyStats,
  registerBackgroundFmHandlers,
  saveBackgroundFmDailyStats,
  useBackgroundFmStore,
} from '../store/backgroundFmStore'
import { usePlayerStore } from '../store/playerStore'

const TICK_INTERVAL_MS = 1000

function readIsWindowBackground(): boolean {
  if (typeof document === 'undefined') return false
  return document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())
}

export function useBackgroundFm(userId: number | null) {
  const enabled = useBackgroundFmStore((s) => s.enabled)
  const fmMode = useBackgroundFmStore((s) => s.fmMode)
  const runMode = useBackgroundFmStore((s) => s.runMode)

  const [controller] = useState(() =>
    createBackgroundFmController(
      {
        getPersonalFm,
        getSongUrl,
        reportPlayStart,
        scrobblePlayRecord,
        trashFmSong,
        getMainPlayingSongId: () => {
          const state = usePlayerStore.getState()
          return state.isPlaying && state.currentSong && state.currentSong.id > 0
            ? state.currentSong.id
            : null
        },
        loadDailyStats: loadBackgroundFmDailyStats,
        saveDailyStats: saveBackgroundFmDailyStats,
      },
      (snapshot) => {
        useBackgroundFmStore.getState().syncSnapshot(snapshot)
      },
    ),
  )

  useEffect(() => {
    registerBackgroundFmHandlers({
      skipNext: () => controller.skipNext(),
      trashCurrent: () => controller.trashCurrent(),
      refreshQueue: () => controller.refreshQueue(),
      retryNow: () => controller.retryNow(),
    })

    const syncVisibility = () => {
      void controller.configure({ isWindowBackground: readIsWindowBackground() })
    }
    const handleOnline = () => {
      if (controller.getSnapshot().status === 'error') {
        void controller.retryNow()
      }
    }
    const handleUnload = () => {
      controller.flushForUnload()
    }

    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('blur', syncVisibility)
    window.addEventListener('focus', syncVisibility)
    window.addEventListener('online', handleOnline)
    window.addEventListener('pagehide', handleUnload)
    window.addEventListener('beforeunload', handleUnload)

    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('blur', syncVisibility)
      window.removeEventListener('focus', syncVisibility)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('pagehide', handleUnload)
      window.removeEventListener('beforeunload', handleUnload)
      registerBackgroundFmHandlers(null)
      controller.flushForUnload()
      controller.dispose()
    }
  }, [controller])

  useEffect(() => {
    void controller.configure({
      enabled,
      userId,
      fmMode,
      runMode,
      isWindowBackground: readIsWindowBackground(),
    })
  }, [controller, enabled, userId, fmMode, runMode])

  useEffect(() => {
    if (!enabled || !userId) return
    const timer = window.setInterval(() => {
      void controller.tick()
    }, TICK_INTERVAL_MS)
    return () => {
      window.clearInterval(timer)
    }
  }, [controller, enabled, userId])
}
