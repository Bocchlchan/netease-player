import { weapiPost } from './client'
import { encryptedRequest } from './encrypt'
import type {
  AccountBindingItem,
  SavedAccountSummary,
  UpdateProfileInput,
  UserDetailInfo,
  UserFollowPageResult,
  UserPersonalRelationPrivacy,
  UserProfile,
  UserVipInfo,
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

export async function logoutAccount(userId?: number): Promise<void> {
  await weapiPost('/weapi/logout', {}).catch(() => {})
  if (window.electronAPI) {
    if (userId && window.electronAPI.removeSavedAccount) {
      await window.electronAPI.removeSavedAccount(userId).catch(() => {})
    }
    await window.electronAPI.clearCookies()
  }
}

export async function listSavedAccounts(): Promise<SavedAccountSummary[]> {
  if (!window.electronAPI?.listSavedAccounts) return []
  return window.electronAPI.listSavedAccounts().catch(() => [])
}

export async function saveCurrentAccount(profile: UserProfile): Promise<SavedAccountSummary[]> {
  if (!window.electronAPI?.saveCurrentAccount || !profile.userId) return []
  return window.electronAPI
    .saveCurrentAccount({
      userId: profile.userId,
      nickname: profile.nickname,
      avatarUrl: profile.avatarUrl,
    })
    .catch(() => [])
}

export async function switchSavedAccount(userId: number): Promise<boolean> {
  if (!window.electronAPI?.switchAccount) {
    throw new Error('当前版本不支持切换账号，请重启或更新客户端')
  }
  return window.electronAPI.switchAccount(userId)
}

export async function removeSavedAccount(userId: number): Promise<SavedAccountSummary[]> {
  if (!window.electronAPI?.removeSavedAccount) return []
  return window.electronAPI.removeSavedAccount(userId)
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

export function formatVipExpiry(expireTime?: number): string {
  if (!expireTime || !Number.isFinite(expireTime) || expireTime <= 0) return ''
  const d = new Date(expireTime)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}.${m}.${day}到期`
}

export function parseVipInfo(raw: unknown, now = Date.now()): UserVipInfo {
  const obj = raw as {
    code?: number
    data?: {
      redVipLevel?: number
      associator?: { vipCode?: number; expireTime?: number }
      musicPackage?: { vipCode?: number; expireTime?: number }
    }
  } | null
  const data = obj?.data
  const redVipLevel = typeof data?.redVipLevel === 'number' ? data.redVipLevel : undefined
  const assocExp = typeof data?.associator?.expireTime === 'number' ? data.associator.expireTime : 0
  const pkgExp = typeof data?.musicPackage?.expireTime === 'number' ? data.musicPackage.expireTime : 0

  if (assocExp > now) {
    return { isVip: true, label: '黑胶VIP', expireTime: assocExp, redVipLevel }
  }
  if (pkgExp > now) {
    return { isVip: true, label: '音乐包', expireTime: pkgExp, redVipLevel }
  }
  return { isVip: false, label: '普通用户', redVipLevel }
}

export async function getVipInfo(): Promise<UserVipInfo | null> {
  for (const path of [
    '/weapi/music-vip-membership/client/vip/info',
    '/weapi/music-vip-membership/front/vip/info',
  ]) {
    try {
      const data = await weapiPost<{ code?: number; data?: unknown }>(path, {})
      if (data?.code === 200 && data.data) {
        return parseVipInfo(data)
      }
    } catch {
      // try fallback endpoint
    }
  }
  return null
}

const BINDING_LABELS: Record<number, string> = {
  1: '手机',
  2: '新浪微博',
  5: '腾讯QQ',
  10: '微信',
  11: '网易邮箱',
  12: '网易通行证',
  14: 'Apple ID',
}

export function parseAccountBindings(raw: unknown): AccountBindingItem[] {
  const obj = raw as {
    code?: number
    bindings?: Array<{ id?: number; type?: number; expired?: boolean }>
  } | null
  if (!Array.isArray(obj?.bindings)) return []
  const seen = new Set<number>()
  const out: AccountBindingItem[] = []
  for (const item of obj.bindings) {
    const type = typeof item.type === 'number' ? item.type : -1
    const label = BINDING_LABELS[type]
    if (!label || seen.has(type)) continue
    seen.add(type)
    out.push({
      id: typeof item.id === 'number' ? item.id : undefined,
      type,
      label,
      expired: Boolean(item.expired),
    })
  }
  return out
}

export async function getAccountBindings(uid: number): Promise<AccountBindingItem[]> {
  const data = await weapiPost<{ code?: number; bindings?: unknown }>(
    `/weapi/user/binding/${uid}`,
    {},
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error('加载绑定信息失败')
  return parseAccountBindings(data)
}

export async function updateUserProfile(input: UpdateProfileInput): Promise<void> {
  const nickname = input.nickname.trim()
  if (!nickname) {
    throw new Error('昵称不能为空')
  }
  const data = await weapiPost<{ code?: number; message?: string; msg?: string }>(
    '/weapi/user/profile/update',
    {
      nickname,
      signature: input.signature.trim(),
      gender: input.gender,
      birthday: input.birthday,
      province: input.province,
      city: input.city,
    },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) {
    throw new Error(data.message || data.msg || `保存资料失败 (${data.code ?? '未知错误'})`)
  }
}

function getTodaySigninKey(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isSignedInToday(uid: number): boolean {
  try {
    return localStorage.getItem(`netease_player_signin_date_${uid}`) === getTodaySigninKey()
  } catch {
    return false
  }
}

export function markSignedInToday(uid: number): void {
  try {
    localStorage.setItem(`netease_player_signin_date_${uid}`, getTodaySigninKey())
  } catch {
    // ignore storage errors
  }
}

export async function dailySignin(): Promise<{ ok: boolean; alreadySigned?: boolean; message: string }> {
  const results = await Promise.all([
    weapiPost<{ code: number; msg?: string; point?: number }>('/weapi/point/dailyTask', { type: 1 }),
    weapiPost<{ code: number; msg?: string; point?: number }>('/weapi/point/dailyTask', { type: 0 }).catch(
      () => null,
    ),
  ])
  if (results.some((r) => r?.code === 301)) throw new Error('NEED_LOGIN')

  let totalPoints = 0
  let anySuccess = false
  let alreadyMsg = ''
  for (const data of results) {
    if (!data) continue
    if (data.code === 200) {
      anySuccess = true
      totalPoints += typeof data.point === 'number' ? data.point : 0
    } else if (data.code === -2 || /重复|已签到/.test(data.msg ?? '')) {
      alreadyMsg = data.msg || '今日已签到'
    }
  }
  if (anySuccess) {
    return {
      ok: true,
      alreadySigned: true,
      message: totalPoints > 0 ? `签到成功，获得 +${totalPoints} 积分` : '签到成功',
    }
  }
  if (alreadyMsg) {
    return { ok: false, alreadySigned: true, message: alreadyMsg }
  }
  const fallbackMsg = results.find((r) => r?.msg)?.msg || '今日已签到'
  return { ok: false, alreadySigned: false, message: fallbackMsg }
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
