import { create } from 'zustand'
import type { UpdateCheckResult, UpdateDownloadProgress } from '../api/types'
import {
  buildInstallerFileName,
  normalizeVersionString,
  shouldAutoDownloadAndInstall,
} from '../core/updateHelpers'
import { showToastMessage } from './toastStore'

export const AUTO_UPDATE_COUNTDOWN_SEC = 8

export type AutoUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'countdown'
  | 'ready'
  | 'installing'
  | 'error'

interface UpdateState {
  status: AutoUpdateStatus
  info: UpdateCheckResult | null
  progress: UpdateDownloadProgress | null
  installerPath: string | null
  downloadedVersion: string | null
  countdownSec: number
  error: string | null
  dismissedVersion: string | null
  bannerVisible: boolean
  autoInstallEnabled: boolean
  setAutoInstallEnabled: (enabled: boolean) => void
  setProgress: (progress: UpdateDownloadProgress) => void
  checkUpdate: (opts?: { silent?: boolean }) => Promise<UpdateCheckResult | null>
  startDownload: (opts?: { autoInstall?: boolean }) => Promise<boolean>
  installNow: (opts?: { silent?: boolean }) => Promise<boolean>
  deferUpdate: () => void
  dismissBanner: () => void
}

let countdownTimer: number | undefined

function clearCountdownTimer() {
  if (countdownTimer !== undefined) {
    window.clearInterval(countdownTimer)
    countdownTimer = undefined
  }
}

function startCountdown(get: () => UpdateState, set: (partial: Partial<UpdateState>) => void) {
  clearCountdownTimer()
  set({
    status: 'countdown',
    countdownSec: AUTO_UPDATE_COUNTDOWN_SEC,
    bannerVisible: true,
    error: null,
  })
  countdownTimer = window.setInterval(() => {
    const state = get()
    if (state.status !== 'countdown') {
      clearCountdownTimer()
      return
    }
    if (state.countdownSec <= 1) {
      clearCountdownTimer()
      void state.installNow({ silent: true })
      return
    }
    set({ countdownSec: state.countdownSec - 1 })
  }, 1000)
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  info: null,
  progress: null,
  installerPath: null,
  downloadedVersion: null,
  countdownSec: 0,
  error: null,
  dismissedVersion: null,
  bannerVisible: false,
  autoInstallEnabled: true,

  setAutoInstallEnabled: (enabled) => {
    set({ autoInstallEnabled: enabled })
    if (!enabled && get().status === 'countdown') {
      clearCountdownTimer()
      set({ status: 'ready', countdownSec: 0 })
    }
  },

  setProgress: (progress) => {
    const currentStatus = get().status
    if (currentStatus === 'downloading' || progress.status === 'downloading' || progress.status === 'verifying') {
      set({ progress })
    }
  },

  checkUpdate: async (opts) => {
    const api = window.electronAPI
    if (!api?.checkForUpdate) return null
    const currentStatus = get().status
    if (currentStatus === 'checking' || currentStatus === 'downloading' || currentStatus === 'installing') {
      return get().info
    }
    const silent = opts?.silent ?? false
    if (!silent) {
      set({ status: 'checking', error: null })
    }
    try {
      const res = await api.checkForUpdate()
      if (!res.ok) {
        if (!silent) {
          set({ info: res, status: 'error', error: res.error || '检查更新失败' })
          showToastMessage(res.error || '检查更新失败')
        }
        return res
      }

      const latest = normalizeVersionString(res.latestVersion)
      const prevDownloaded = get().downloadedVersion
      const hasFreshReadyPackage =
        Boolean(get().installerPath) &&
        Boolean(latest) &&
        prevDownloaded === latest

      if (!res.hasUpdate || !latest) {
        clearCountdownTimer()
        set({
          info: res,
          status: 'idle',
          error: null,
          bannerVisible: false,
          countdownSec: 0,
        })
        if (!silent) {
          showToastMessage(res.latestVersion ? `当前已是最新版本 v${normalizeVersionString(res.currentVersion)}` : '暂无适用于此 Mac 的发布包')
        }
        return res
      }

      set({ info: res, error: null })

      if (!silent) {
        showToastMessage(`发现新版本 v${latest}`)
      }

      if (hasFreshReadyPackage) {
        if (shouldAutoDownloadAndInstall(get().autoInstallEnabled, res, get().dismissedVersion) && silent) {
          startCountdown(get, set)
        } else {
          set({ status: 'ready', bannerVisible: true })
        }
        return res
      }

      if (res.downloadUrl && shouldAutoDownloadAndInstall(get().autoInstallEnabled, res, get().dismissedVersion)) {
        if (silent) {
          void get().startDownload({ autoInstall: true })
        } else {
          set({ status: 'available', bannerVisible: true })
        }
        return res
      }

      if (res.isDev) {
        set({ status: 'available', bannerVisible: false })
        if (silent) {
          showToastMessage(`发现新版本 v${latest}（开发模式不自动覆盖安装）`)
        }
        return res
      }

      const isDismissed =
        Boolean(get().dismissedVersion) && normalizeVersionString(get().dismissedVersion) === latest
      set({
        status: 'available',
        bannerVisible: !isDismissed || !silent,
      })
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : '检查更新失败'
      if (!silent) {
        set({ status: 'error', error: msg })
        showToastMessage(msg)
      }
      return null
    }
  },

  startDownload: async (opts) => {
    const api = window.electronAPI
    const state = get()
    const info = state.info
    if (!info?.downloadUrl) return false
    if (state.status === 'downloading' || state.status === 'installing') return false

    const latest = normalizeVersionString(info.latestVersion)
    if (state.installerPath && state.downloadedVersion === latest) {
      if (opts?.autoInstall && !info.isDev) {
        startCountdown(get, set)
      } else {
        set({ status: 'ready', bannerVisible: true })
      }
      return true
    }

    clearCountdownTimer()
    set({
      status: 'downloading',
      bannerVisible: true,
      error: null,
      progress: {
        downloaded: 0,
        total: info.size ?? 0,
        percent: 0,
        status: 'downloading',
      },
    })

    const fileName = buildInstallerFileName(info.latestVersion)
    try {
      if (api?.downloadUpdate) {
        const res = await api.downloadUpdate({
          url: info.downloadUrl,
          fileName,
          expectedSha256: info.sha256,
          expectedSize: info.size,
        })
        if (!res.ok || !res.path) {
          const msg = res.error || '下载更新失败'
          set({ status: 'error', error: msg, bannerVisible: true })
          showToastMessage(msg)
          return false
        }
        set({
          installerPath: res.path,
          downloadedVersion: latest || null,
          error: null,
          progress: {
            downloaded: info.size ?? get().progress?.downloaded ?? 0,
            total: info.size ?? get().progress?.total ?? 0,
            percent: 100,
            status: 'ready',
          },
        })
        const shouldCountdown =
          (opts?.autoInstall ?? get().autoInstallEnabled) && !info.isDev
        if (shouldCountdown) {
          startCountdown(get, set)
        } else {
          set({ status: 'ready', bannerVisible: true })
          showToastMessage(`新版本 v${latest || 'latest'} 已下载，可安装更新`)
        }
        return true
      }

      if (api?.downloadAndOpenUpdate) {
        const res = await api.downloadAndOpenUpdate(info.downloadUrl, fileName)
        if (res.ok) {
          set({ status: 'installing', bannerVisible: true })
          showToastMessage('已打开磁盘映像')
          return true
        }
        const msg = res.error || '下载更新失败'
        set({ status: 'error', error: msg, bannerVisible: true })
        showToastMessage(msg)
        return false
      }
      return false
    } catch (err) {
      const msg = err instanceof Error ? err.message : '下载更新失败'
      set({ status: 'error', error: msg, bannerVisible: true })
      showToastMessage(msg)
      return false
    }
  },

  installNow: async (opts) => {
    const api = window.electronAPI
    const state = get()
    clearCountdownTimer()

    if (!state.installerPath) {
      return state.startDownload({ autoInstall: true })
    }
    if (!api?.installUpdate) return false
    if (state.status === 'installing') return true

    const silent = opts?.silent ?? !state.info?.isDev
    set({ status: 'installing', bannerVisible: true, error: null, countdownSec: 0 })
    try {
      const res = await api.installUpdate(state.installerPath, silent)
      if (!res.ok) {
        const msg = res.error || '无法安装更新'
        set({ status: 'error', error: msg, bannerVisible: true })
        showToastMessage(msg)
        return false
      }
      if (!silent) {
        set({ status: 'ready', bannerVisible: true })
        showToastMessage('已打开磁盘映像，请将 cTunes 拖入应用程序目录')
      }
      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : '无法安装更新'
      set({ status: 'error', error: msg, bannerVisible: true })
      showToastMessage(msg)
      return false
    }
  },

  deferUpdate: () => {
    clearCountdownTimer()
    const state = get()
    const latest = normalizeVersionString(state.info?.latestVersion)
    set({
      dismissedVersion: latest || state.dismissedVersion,
      bannerVisible: false,
      countdownSec: 0,
      status: state.installerPath ? 'ready' : state.info?.hasUpdate ? 'available' : 'idle',
    })
  },

  dismissBanner: () => {
    clearCountdownTimer()
    const state = get()
    const latest = normalizeVersionString(state.info?.latestVersion)
    set({
      dismissedVersion: latest || state.dismissedVersion,
      bannerVisible: false,
      countdownSec: 0,
      status: state.installerPath ? 'ready' : state.info?.hasUpdate ? 'available' : 'idle',
    })
  },
}))
