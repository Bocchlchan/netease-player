import { useEffect } from 'react'
import { useUpdateStore } from '../store/updateStore'

const INITIAL_CHECK_DELAY_MS = 3500
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

export function useAutoUpdater() {
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.checkForUpdate) return

    const offProgress = api.onUpdateProgress?.((payload) => {
      useUpdateStore.getState().setProgress(payload)
    })

    let active = true
    let autoCheckEnabled = true

    const runCheck = async () => {
      if (!active || !api.getDesktopConfig) return
      try {
        const cfg = await api.getDesktopConfig()
        if (!active) return
        autoCheckEnabled = cfg.autoCheckUpdate !== false
        useUpdateStore.getState().setAutoInstallEnabled(cfg.autoInstallUpdate !== false)
        if (!autoCheckEnabled) return
        await useUpdateStore.getState().checkUpdate({ silent: true })
      } catch {
        // Ignore silent background update check failures
      }
    }

    const firstTimer = window.setTimeout(() => {
      void runCheck()
    }, INITIAL_CHECK_DELAY_MS)

    const intervalTimer = window.setInterval(() => {
      void runCheck()
    }, CHECK_INTERVAL_MS)

    return () => {
      active = false
      window.clearTimeout(firstTimer)
      window.clearInterval(intervalTimer)
      offProgress?.()
    }
  }, [])
}
