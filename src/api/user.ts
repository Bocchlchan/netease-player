import { weapiPost } from './client'
import { encryptedRequest } from './encrypt'
import type {
  UserDetailInfo,
  UserFollowPageResult,
  UserPersonalRelationPrivacy,
  UserProfile,
} from './types'

export async function getLoginQrKey(): Promise<string> {
  const data = await weapiPost<{ code: number; unikey?: string }>(
    '/weapi/login/qrcode/unikey',
    { type: 3 },
    { os: 'pc', appver: '2.10.11.201538' },
  )
  if (!data.unikey) {
    throw new Error('获取登录二维码失败')
  }
  return data.unikey
}

export async function checkLoginQr(
  key: string,
): Promise<{ code: number; message?: string; msg?: string }> {
  return weapiPost<{ code: number; message?: string; msg?: string }>(
    '/weapi/login/qrcode/client/login',
    {
      key,
      type: 3,
    },
    { os: 'pc', appver: '2.10.11.201538' },
  )
}

export async function getAccountInfo(): Promise<UserProfile | null> {
  const data = await weapiPost<{
    code: number
    profile?: UserProfile | null
  }>('/weapi/w/nuser/account/get', {})
  return data.profile ?? null
}

export async function logoutAccount(): Promise<void> {
  await weapiPost('/weapi/logout', {}).catch(() => {})
  if (window.electronAPI) {
    await window.electronAPI.clearCookies()
  }
}

export async function getUserDetail(uid: number): Promise<UserDetailInfo | null> {
  const data = await weapiPost<{
    code: number
    level?: number
    listenSongs?: number
    profile?: UserProfile
  }>(`/weapi/v1/user/detail/${uid}`, {})
  if (data.code !== 200) return null
  return {
    level: data.level,
    listenSongs: data.listenSongs,
    profile: data.profile,
  }
}

export async function getUserFollows(uid: number, limit = 50, offset = 0): Promise<UserProfile[]> {
  const data = await weapiPost<{ code: number; follow?: UserProfile[] }>(
    `/weapi/user/getfollows/${uid}`,
    { offset, limit, order: true },
  )
  return data.follow ?? []
}

function isPrivacyErrorCodeOrMessage(code?: number, message?: string): boolean {
  if (code === 400 || code === 403 || code === 405) return true
  return /隐私|权限|不可见|不开放|关闭/.test(message ?? '')
}

export async function getUserPersonalRelationPrivacy(
  uid: number,
): Promise<UserPersonalRelationPrivacy | null> {
  try {
    const data = await weapiPost<{
      code?: number
      data?: {
        userRelationDTO?: {
          canSeeFansOrFollows?: boolean
          fansOrFollowsToastText?: string
        }
      }
    }>('/weapi/user/personal/page/info', { userId: uid })
    const dto = data.data?.userRelationDTO
    if (!dto || typeof dto.canSeeFansOrFollows !== 'boolean') {
      return null
    }
    return {
      canSeeFansOrFollows: dto.canSeeFansOrFollows,
      privacyMessage: dto.fansOrFollowsToastText || '主人关闭了权限',
    }
  } catch {
    return null
  }
}

export async function getRelationPage(
  uid: number,
  kind: 'follows' | 'fans',
  limit: number,
  offset: number,
  checkPrivacy: boolean,
): Promise<UserFollowPageResult> {
  const follows = kind === 'follows'
  const label = follows ? '关注' : '粉丝'
  const [privacy, data] = await Promise.all([
    checkPrivacy && offset === 0 ? getUserPersonalRelationPrivacy(uid) : null,
    weapiPost<{
      code?: number
      message?: string
      msg?: string
      follow?: UserProfile[]
      followeds?: UserProfile[]
      more?: boolean
    }>(
      `/weapi/user/${follows ? 'getfollows' : 'getfolloweds'}/${uid}`,
      follows ? { offset, limit, order: true } : { userId: uid, time: '0', limit, offset, getcounts: 'true' },
      { os: 'pc', appver: '2.10.11.201538' },
    ),
  ])
  if (privacy?.canSeeFansOrFollows === false) {
    return { users: [], more: false, privacyBlocked: true, privacyMessage: privacy.privacyMessage }
  }
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) {
    const errMsg = data.message || data.msg || ''
    if (isPrivacyErrorCodeOrMessage(data.code, errMsg)) {
      return {
        users: [],
        more: false,
        privacyBlocked: true,
        privacyMessage: errMsg || `由于对方隐私设置，${label}列表不可见`,
      }
    }
    throw new Error(errMsg || `加载${label}列表失败`)
  }
  return { users: (follows ? data.follow : data.followeds) ?? [], more: Boolean(data.more) }
}

export async function toggleFollowUser(uid: number, follow: boolean): Promise<boolean> {
  const subPath = follow ? `/user/follow/${uid}` : `/user/delfollow/${uid}`
  type FollowResp = {
    code?: number
    message?: string
    msg?: string
    dialog?: { title?: string; subtitle?: string }
    data?: { blockText?: string }
  }

  let data: FollowResp | null = null
  try {
    data = await weapiPost<FollowResp>(
      `/weapi${subPath}`,
      {},
      { os: 'pc', appver: '2.10.11.201538' },
      { omitCsrf: true },
    )
  } catch {
    data = null
  }

  const shouldFallbackEapi =
    !data || data.code === 250 || data.code === -460 || data.code === -462
  if (shouldFallbackEapi && window.electronAPI?.neteaseEapiPost) {
    try {
      const eapiRes = (await window.electronAPI.neteaseEapiPost(
        'interface.music.163.com',
        `/eapi${subPath}`,
        {},
        { os: 'pc', useWatchman: true },
      )) as FollowResp
      if (eapiRes && (eapiRes.code === 200 || eapiRes.code === 201 || !data)) {
        data = eapiRes
      }
    } catch {
    }
  }

  if (!data) {
    throw new Error(follow ? '关注用户失败' : '取消关注失败')
  }

  if (data.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (data.code === 200 || data.code === 201) {
    return true
  }
  if (data.code === 400) {
    throw new Error('不能关注自己')
  }
  if (data.code === 320) {
    throw new Error('关注数量已达上限')
  }
  if (data.code === 315) {
    throw new Error('根据对方隐私设置，你没有该操作权限')
  }
  if (data.code === 316) {
    throw new Error('你已将 TA 拉黑，请先解除黑名单后再关注')
  }
  if (data.code === -462) {
    throw new Error(data.data?.blockText || data.message || data.msg || '触发安全验证，请在官方客户端确认后重试')
  }
  if (data.code === 250) {
    throw new Error(
      data.dialog?.subtitle ||
        data.message ||
        data.msg ||
        '关注异常，请稍后重试或切换网络环境',
    )
  }
  throw new Error(data.message || data.msg || (follow ? '关注用户失败' : '取消关注失败'))
}

export async function removeFollowerUser(
  uid: number,
): Promise<{ removed: boolean; unblacklisted: boolean }> {
  type BlacklistResp = { code?: number; message?: string; msg?: string }

  let addRes: BlacklistResp | null = null
  if (window.electronAPI?.neteaseEapiPost) {
    try {
      addRes = (await window.electronAPI.neteaseEapiPost(
        'interface.music.163.com',
        '/eapi/blacklist/add',
        { userid: uid },
        { os: 'pc', useWatchman: true },
      )) as BlacklistResp
    } catch {
      addRes = null
    }
  }
  if (!addRes) {
    addRes = await weapiPost<BlacklistResp>(
      '/weapi/blacklist/add',
      { userid: uid },
      { os: 'pc', appver: '2.10.11.201538' },
    )
  }

  if (addRes.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (addRes.code === -1) {
    throw new Error('该用户已在黑名单中，请先在黑名单设置中处理')
  }
  if (addRes.code === -2) {
    throw new Error('黑名单已满，请先清理后再试')
  }
  if (addRes.code !== 200) {
    throw new Error(addRes.message || addRes.msg || '移除粉丝失败')
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
  let unblacklisted = false
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      let delRes: { code?: number } | null = null
      if (window.electronAPI?.neteaseEapiPost) {
        try {
          delRes = (await window.electronAPI.neteaseEapiPost(
            'interface.music.163.com',
            '/eapi/blacklist/delete',
            { userid: uid },
            { os: 'pc', useWatchman: true },
          )) as { code?: number }
        } catch {
          delRes = null
        }
      }
      if (!delRes) {
        delRes = await weapiPost<{ code?: number }>(
          '/weapi/blacklist/delete',
          { userid: uid },
          { os: 'pc', appver: '2.10.11.201538' },
        )
      }
      if (delRes.code === 200) {
        unblacklisted = true
        break
      }
    } catch {
      unblacklisted = false
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  return { removed: true, unblacklisted }
}

export async function dailySignin(): Promise<{ ok: boolean; message: string }> {
  const data = await weapiPost<{ code: number; msg?: string; point?: number }>(
    '/weapi/point/dailyTask',
    { type: 1 },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code === 200) {
    return { ok: true, message: data.point ? `签到成功，获得 +${data.point} 积分` : '签到成功' }
  }
  return { ok: false, message: data.msg || '今日已签到' }
}

export async function sendPhoneCaptcha(phone: string, ctcode = '86'): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/sms/captcha/sent', {
    cellphone: phone.trim(),
    ctcode,
  })
  if (data.code !== 200) {
    throw new Error(data.message || `发送验证码失败 (${data.code})`)
  }
  return true
}

export async function loginWithPhoneCaptcha(
  phone: string,
  captcha: string,
  ctcode = '86',
): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string; msg?: string }>(
    '/weapi/login/cellphone',
    {
      phone: phone.trim(),
      countrycode: ctcode,
      captcha: captcha.trim(),
      rememberLogin: 'true',
    },
    { os: 'pc' },
  )
  if (data.code !== 200) {
    throw new Error(data.message || data.msg || `登录失败 (${data.code})`)
  }
  return true
}

function extractCsrfFromCookieInput(raw: string): string {
  const cleaned = raw.trim().replace(/^cookie\s*:\s*/i, '').trim()
  if (!/(?:^|;\s*)MUSIC_U=/.test(cleaned)) return ''
  let csrf = ''
  for (const part of cleaned.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    if (part.slice(0, idx).trim() === '__csrf') {
      csrf = part.slice(idx + 1).trim()
    }
  }
  return /^[A-Za-z0-9._-]{1,128}$/.test(csrf) ? csrf : ''
}

export async function loginWithCookie(cookie: string): Promise<UserProfile> {
  const trimmed = cookie.trim()
  if (!trimmed) {
    throw new Error('请输入有效的 MUSIC_U 或导出的 Cookie')
  }
  if (!window.electronAPI?.importCookie) {
    throw new Error('当前版本不支持 Cookie 登录，请重启或更新客户端')
  }
  const csrfToken = extractCsrfFromCookieInput(trimmed)
  const { params, encSecKey } = encryptedRequest({ csrf_token: csrfToken })
  const body = new URLSearchParams({ params, encSecKey }).toString()
  const data = (await window.electronAPI.importCookie(trimmed, body)) as {
    code?: number
    profile?: UserProfile | null
    error?: string
  } | null
  if (data?.code !== 200 || !data.profile?.userId) {
    throw new Error(data?.error || 'Cookie 无效或已过期，请重新导出')
  }
  return data.profile
}
