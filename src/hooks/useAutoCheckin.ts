import { useEffect } from 'react'
import {
  dailySignin,
  isSignedInToday,
  isVinylSignedInToday,
  markSignedInToday,
  markVinylSignedInToday,
  vinylCheckin,
} from '../api/netease'
import { runAutoCheckin } from '../core/autoCheckin'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'

const CHECKIN_DELAY_MS = 800
const CHECKIN_INTERVAL_MS = 60 * 60 * 1000

export function useAutoCheckin(userId: number | null) {
  const enabled = usePlayerStore((s) => s.autoCheckinEnabled)

  useEffect(() => {
    if (!enabled || !userId) return
    let active = true

    const attempt = async () => {
      if (!active) return
      const outcome = await runAutoCheckin(userId, {
        isSignedInToday,
        isVinylSignedInToday,
        markSignedInToday,
        markVinylSignedInToday,
        dailySignin,
        vinylCheckin,
      })
      if (active && outcome.message) {
        showToastMessage(outcome.message)
      }
    }

    const timer = window.setTimeout(() => {
      void attempt()
    }, CHECKIN_DELAY_MS)
    const interval = window.setInterval(() => {
      void attempt()
    }, CHECKIN_INTERVAL_MS)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void attempt()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      active = false
      window.clearTimeout(timer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled, userId])
}
