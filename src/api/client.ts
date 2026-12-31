import { encryptedRequest } from './encrypt'

const BASE_PREFIX = '/api/netease'

export function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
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

export async function clientApiPost<T = unknown>(
  apiPath: string,
  params: Record<string, unknown> = {},
  options?: { useWatchman?: boolean; preferXeapi?: boolean },
): Promise<T> {
  const normalized = apiPath.startsWith('/api/')
    ? apiPath
    : apiPath.startsWith('/weapi/')
      ? `/api/${apiPath.slice(7)}`
      : apiPath.startsWith('/eapi/')
        ? `/api/${apiPath.slice(6)}`
        : `/api/${apiPath.replace(/^\/+/, '')}`
  const sub = normalized.slice(5)
  if (options?.preferXeapi !== false && window.electronAPI?.neteaseXeapiPost) {
    try {
      return (await window.electronAPI.neteaseXeapiPost(
        `/xeapi/${sub}`,
        params,
        options?.useWatchman,
      )) as T
    } catch {
    }
  }
  if (window.electronAPI?.neteaseEapiPost) {
    try {
      return (await window.electronAPI.neteaseEapiPost(
        'interface.music.163.com',
        `/eapi/${sub}`,
        params,
        { os: 'pc', useWatchman: options?.useWatchman },
      )) as T
    } catch {
    }
  }
  return weapiPost<T>(`/weapi/${sub}`, params, { os: 'pc' })
}

export async function uploadNosImage(
  filenamePrefix: string,
  dataUrl: string,
  ext: 'jpg' | 'png',
): Promise<string> {
  if (!window.electronAPI?.uploadImageNos) {
    throw new Error('图片上传仅支持桌面端')
  }
  const mime = ext === 'png' ? 'image/png' : 'image/jpeg'
  const alloc = await clientApiPost<{
    code?: number
    result?: { objectKey?: string; token?: string; docId?: string }
  }>('/api/nos/token/alloc', {
    bucket: 'yyimgs',
    ext,
    filename: `${filenamePrefix}.${ext}`,
    local: false,
    nos_product: 0,
    return_body: '{"code":200,"size":"$(ObjectSize)"}',
    type: 'image',
  })
  const nos = alloc?.result
  if (!nos?.objectKey || !nos?.token || !nos?.docId) {
    throw new Error('获取图片上传凭证失败')
  }
  await window.electronAPI.uploadImageNos({
    objectKey: nos.objectKey,
    nosToken: nos.token,
    mime,
    dataBase64: dataUrl,
  })
  return nos.docId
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
          { os: 'osx', appver: '3.1.10.5100', osver: '15.5' },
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
