import { encryptedRequest } from './encrypt'

const BASE_PREFIX = '/api/netease'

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
    for (const host of [
      'clientlog.music.163.com',
      'clientlog3.music.163.com',
      'interface3.music.163.com',
    ]) {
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
  }
  try {
    const data = await weapiPost<{ code: number }>('/weapi/feedback/weblog', payload, {
      os: 'osx',
      appver: '3.1.10.5100',
      osver: '15.5',
      channel: 'netease',
    })
    return data.code === 200
  } catch {
    return false
  }
}
