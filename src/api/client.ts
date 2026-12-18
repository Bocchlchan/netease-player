import { encryptedRequest } from './encrypt'
import type {
  BingTranslationItem,
  DesktopConfig,
  DownloadedFileInfo,
  DownloadProgressPayload,
  ExternalLyricCandidatePayload,
  GpuDecodeStatus,
} from './types'

const BASE_PREFIX = '/api/netease'

declare global {
  interface Window {
    electronAPI?: {
      neteasePost: (
        path: string,
        body: string,
        customCookies?: Record<string, string>,
      ) => Promise<unknown>
      neteaseEapiPost?: (
        host: string,
        apiPath: string,
        payload: Record<string, unknown>,
        headerOverride?: {
          os?: string
          appver?: string
          osver?: string
          checkToken?: string
          useWatchman?: boolean
        },
      ) => Promise<unknown>
      getCheckToken?: () => Promise<string>
      getCsrfToken: () => Promise<string>
      clearCookies: () => Promise<boolean>
      downloadFile: (
        id: number,
        url: string,
        fileName: string,
      ) => Promise<{ ok: boolean; filePath?: string; dir?: string }>
      cancelDownload?: (id: number) => Promise<boolean>
      getDownloadDir: () => Promise<string>
      chooseDownloadDir: () => Promise<{ ok: boolean; dir: string }>
      getLocalMusicDirs?: () => Promise<string[]>
      addLocalMusicDir?: () => Promise<{ ok: boolean; dirs: string[] }>
      removeLocalMusicDir?: (dir: string) => Promise<string[]>
      listDownloads: () => Promise<DownloadedFileInfo[]>
      showItemInFolder: (filePath: string) => Promise<boolean>
      deleteDownload: (filePath: string) => Promise<boolean>
      openDownloadDir: () => Promise<boolean>
      onDownloadProgress: (cb: (payload: DownloadProgressPayload) => void) => () => void
      windowMinimize: () => Promise<void>
      windowToggleMaximize: () => Promise<boolean>
      windowIsMaximized: () => Promise<boolean>
      windowClose: () => Promise<void>
      onWindowMaximizedChange: (cb: (isMax: boolean) => void) => () => void
      setPowerSaveBlocker?: (active: boolean) => Promise<boolean>
      getDesktopConfig?: () => Promise<DesktopConfig>
      updateDesktopConfig?: (
        patch: Partial<DesktopConfig>,
      ) => Promise<{ config: DesktopConfig }>
      getGpuStatus?: () => Promise<GpuDecodeStatus>
      relaunchApp?: () => Promise<void>
      getCacheSize?: () => Promise<number>
      clearCache?: () => Promise<{ ok: boolean; size: number }>
      syncPlaybackState?: (state: { title: string; artist: string; isPlaying: boolean }) => void
      toggleDesktopLyric?: (visible?: boolean) => Promise<boolean>
      updateDesktopLyric?: (payload: {
        text: string
        translation: string
        isPlaying: boolean
      }) => void
      setDesktopLyricLocked?: (locked: boolean) => Promise<boolean>
      sendPlayerCommand?: (cmd: string) => void
      openExternal?: (url: string) => Promise<boolean>
      readLocalLrc?: (
        audioPath: string,
      ) => Promise<{ ok: boolean; lrc: string; fileName?: string }>
      scrapeExternalLyric?: (params: {
        title: string
        artist: string
        durationSec: number
        sources: { kugou?: boolean; lrclib?: boolean }
      }) => Promise<{ ok: boolean; candidates: ExternalLyricCandidatePayload[] }>
      translateLyricsBing?: (params: {
        texts: string[]
        to?: string
      }) => Promise<{ ok: boolean; items: BingTranslationItem[] }>
      showNotification?: (payload: {
        title: string
        body: string
        onlyWhenUnfocused?: boolean
      }) => Promise<{ shown: boolean; reason?: string }>
      onPlayerCommand?: (cb: (cmd: string) => void) => () => void
      onDesktopLyricStateChange?: (cb: (visible: boolean) => void) => () => void
    }
  }
}

export async function weapiPost<T = unknown>(
  path: string,
  params: Record<string, unknown> = {},
  customCookies?: Record<string, string>,
  options?: { omitCsrf?: boolean },
): Promise<T> {
  const omitCsrf = Boolean(options?.omitCsrf)
  const csrfToken =
    !omitCsrf && window.electronAPI?.getCsrfToken
      ? await window.electronAPI.getCsrfToken()
      : ''

  const { params: encParams, encSecKey } = encryptedRequest(
    omitCsrf
      ? { ...params }
      : {
          ...params,
          csrf_token: csrfToken,
        },
  )

  const body = new URLSearchParams({
    params: encParams,
    encSecKey,
  })

  if (window.electronAPI) {
    const querySep = path.includes('?') ? '&' : '?'
    const fullPath =
      !omitCsrf && csrfToken
        ? `${path}${querySep}csrf_token=${encodeURIComponent(csrfToken)}`
        : path
    return window.electronAPI.neteasePost(fullPath, body.toString(), customCookies) as Promise<T>
  }

  const res = await fetch(`${BASE_PREFIX}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    credentials: 'include',
  })

  if (!res.ok) {
    throw new Error(`API 请求失败: ${res.status} ${res.statusText}`)
  }

  return res.json() as Promise<T>
}

export async function sendPlaybackWeblog(logEntry: Record<string, unknown>): Promise<boolean> {
  const payload = { logs: JSON.stringify([logEntry]) }
  if (window.electronAPI?.neteaseEapiPost) {
    for (const host of ['clientlog3.music.163.com', 'interface3.music.163.com']) {
      try {
        const res = (await window.electronAPI.neteaseEapiPost(
          host,
          '/eapi/feedback/weblog',
          payload,
        )) as { code?: number }
        if (res?.code === 200) return true
      } catch {
      }
    }
    return false
  }
  const data = await weapiPost<{ code: number }>('/weapi/feedback/weblog', payload, {
    os: 'osx',
    appver: '3.1.10.5100',
    osver: '15.5',
    channel: 'netease',
  })
  return data.code === 200
}
