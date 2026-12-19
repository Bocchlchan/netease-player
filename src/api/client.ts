import { encryptedRequest } from './encrypt'

const BASE_PREFIX = '/api/netease'

export async function weapiPost<T = unknown>(
  path: string,
  params: Record<string, unknown> = {},
  customCookies?: Record<string, string>,
  options?: { omitCsrf?: boolean; signal?: AbortSignal },
): Promise<T> {
  const omitCsrf = Boolean(options?.omitCsrf)
  if (!window.electronAPI) {
    const res = await fetch(BASE_PREFIX, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, params, pc: customCookies?.os === 'pc', omitCsrf }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options?.signal ?? AbortSignal.timeout(15000),
    })
    if (!res.ok) {
      const detail = await res.json().catch(() => null)
      throw new Error(detail?.error ?? `网易云请求失败（${res.status}）`)
    }
    return res.json() as Promise<T>
  }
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

  const querySep = path.includes('?') ? '&' : '?'
  const fullPath = !omitCsrf && csrfToken ? `${path}${querySep}csrf_token=${encodeURIComponent(csrfToken)}` : path
  return window.electronAPI.neteasePost(fullPath, body.toString(), customCookies) as Promise<T>
}

export interface EapiHeaderOverride {
  os?: string
  appver?: string
  osver?: string
  checkToken?: string
  useWatchman?: boolean
}

export function canUseEapi(): boolean {
  return typeof window !== 'undefined' && (!window.electronAPI || Boolean(window.electronAPI.neteaseEapiPost))
}

export async function eapiPost<T = unknown>(
  host: string,
  path: string,
  params: Record<string, unknown> = {},
  headerOverride?: EapiHeaderOverride,
): Promise<T> {
  if (window.electronAPI?.neteaseEapiPost) {
    return window.electronAPI.neteaseEapiPost(host, path, params, headerOverride) as Promise<T>
  }
  const res = await fetch(BASE_PREFIX, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ protocol: 'eapi', host, path, params, headerOverride }),
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    const detail = await res.json().catch(() => null)
    throw new Error(detail?.error ?? `网易云请求失败（${res.status}）`)
  }
  return res.json() as Promise<T>
}

export async function sendPlaybackWeblog(logEntry: Record<string, unknown>): Promise<boolean> {
  const payload = { logs: JSON.stringify([logEntry]) }
  if (canUseEapi()) {
    for (const host of ['clientlog3.music.163.com', 'interface3.music.163.com']) {
      try {
        const res = (await eapiPost(host, '/eapi/feedback/weblog', payload)) as { code?: number }
        if (res?.code === 200) return true
      } catch {
      }
    }
    if (window.electronAPI) return false
  }
  const data = await weapiPost<{ code: number }>('/weapi/feedback/weblog', payload, {
    os: 'osx',
    appver: '3.1.10.5100',
    osver: '15.5',
    channel: 'netease',
  })
  return data.code === 200
}
