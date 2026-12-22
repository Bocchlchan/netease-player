import { weapiPost } from './client'
import { encryptedRequest } from './encrypt'
import type {
  AccountBindingItem,
  CheckinDayItem,
  CheckinMilestoneItem,
  CheckinOverview,
  SavedAccountSummary,
  UpdateProfileInput,
  UserDetailInfo,
  UserFollowPageResult,
  UserLevelInfo,
  UserPersonalRelationPrivacy,
  UserProfile,
  UserVipInfo,
  VinylCheckinDetail,
  VinylCheckinPrize,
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

export function parseUserLevel(raw: unknown): UserLevelInfo | null {
  const obj = raw as {
    code?: number
    full?: boolean
    data?: {
      level?: number
      progress?: number
      nowPlayCount?: number
      nextPlayCount?: number
      nowLoginCount?: number
      nextLoginCount?: number
      info?: string
    }
  } | null
  if (!obj || obj.code !== 200 || !obj.data || typeof obj.data.level !== 'number') return null
  const d = obj.data
  const rawProgress = typeof d.progress === 'number' && Number.isFinite(d.progress) ? d.progress : 0
  return {
    level: d.level ?? 0,
    progress: Math.max(0, Math.min(1, rawProgress)),
    nowPlayCount: typeof d.nowPlayCount === 'number' ? d.nowPlayCount : 0,
    nextPlayCount: typeof d.nextPlayCount === 'number' ? d.nextPlayCount : 0,
    nowLoginCount: typeof d.nowLoginCount === 'number' ? d.nowLoginCount : 0,
    nextLoginCount: typeof d.nextLoginCount === 'number' ? d.nextLoginCount : 0,
    info: typeof d.info === 'string' ? d.info : undefined,
    full: Boolean(obj.full || (d.level ?? 0) >= 10),
  }
}

export async function getUserLevel(): Promise<UserLevelInfo> {
  const data = await weapiPost<{ code?: number; full?: boolean; data?: unknown }>(
    '/weapi/user/level',
    {},
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  const parsed = parseUserLevel(data)
  if (!parsed) throw new Error('获取等级信息失败')
  return parsed
}

function getTodaySigninKey(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function buildDefaultDaySlots(now = new Date(), todaySigned = false): CheckinDayItem[] {
  const items: CheckinDayItem[] = []
  for (let offset = -3; offset <= 0; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    const isToday = offset === 0
    items.push({
      label: isToday ? '今天' : `${d.getDate()}日`,
      signed: isToday ? todaySigned : false,
      isToday,
    })
  }
  return items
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

export function clearSignedInToday(uid: number): void {
  try {
    localStorage.removeItem(`netease_player_signin_date_${uid}`)
  } catch {
    // ignore storage errors
  }
}

export function isVinylSignedInToday(uid: number): boolean {
  try {
    return localStorage.getItem(`netease_player_vinyl_signin_date_${uid}`) === getTodaySigninKey()
  } catch {
    return false
  }
}

export function markVinylSignedInToday(uid: number): void {
  try {
    localStorage.setItem(`netease_player_vinyl_signin_date_${uid}`, getTodaySigninKey())
  } catch {
    // ignore storage errors
  }
}

export function clearVinylSignedInToday(uid: number): void {
  try {
    localStorage.removeItem(`netease_player_vinyl_signin_date_${uid}`)
  } catch {
    // ignore storage errors
  }
}

export function parseSignCalendar(
  raw: unknown,
  fallbackNowMs = Date.now(),
): { loaded: boolean; signedToday: boolean; longestStreak: number; currentStreak: number } {
  const obj = raw as {
    code?: number
    data?: { signStr?: string; curTimeStamp?: number }
  } | null
  if (!obj || obj.code !== 200 || !obj.data || typeof obj.data.signStr !== 'string') {
    return { loaded: false, signedToday: false, longestStreak: 0, currentStreak: 0 }
  }
  const signs = obj.data.signStr
  const nowMs = typeof obj.data.curTimeStamp === 'number' && obj.data.curTimeStamp > 0
    ? obj.data.curTimeStamp
    : fallbackNowMs
  const dayIndex = new Date(nowMs).getDate() - 1
  const signedToday = dayIndex >= 0 && dayIndex < signs.length && signs[dayIndex] === '1'

  let longestStreak = 0
  let run = 0
  for (let i = 0; i < signs.length; i++) {
    run = signs[i] === '1' ? run + 1 : 0
    if (run > longestStreak) longestStreak = run
  }

  let currentStreak = 0
  let cursor = signedToday ? dayIndex : dayIndex - 1
  while (cursor >= 0 && cursor < signs.length && signs[cursor] === '1') {
    currentStreak++
    cursor--
  }

  return { loaded: true, signedToday, longestStreak, currentStreak }
}

export function parseSignLotteries(
  raw: unknown,
  streakDays = 0,
): Array<{ day: number; lotteryId: number; claimed: boolean; reached: boolean }> {
  const obj = raw as {
    code?: number
    data?: {
      lotteryConfig?: Array<{
        signDay?: number
        baseLotteryId?: number
        baseLotteryStatus?: number
      }>
    }
  } | null
  const list = obj?.code === 200 ? obj.data?.lotteryConfig : undefined
  if (!Array.isArray(list)) return []
  return list
    .filter((item) => typeof item?.signDay === 'number' && item.signDay > 0)
    .map((item) => ({
      day: item.signDay ?? 0,
      lotteryId: typeof item.baseLotteryId === 'number' ? item.baseLotteryId : 0,
      claimed: item.baseLotteryStatus === 1,
      reached: streakDays >= (item.signDay ?? 0),
    }))
    .sort((a, b) => a.day - b.day)
}

export function parseMusicSignStatus(raw: unknown): {
  loaded: boolean
  signedToday: boolean
  text?: string
  todaySignTime?: number
  days: CheckinDayItem[]
} {
  const obj = raw as {
    code?: number
    data?: {
      text?: string
      subText?: string
      btnText?: string
      signInfoList?: Array<{
        dayText?: string
        sign?: boolean
        today?: boolean
        songCoverUrl?: string | null
        signTime?: number
      }>
    }
  } | null
  if (!obj || obj.code !== 200 || !obj.data || typeof obj.data !== 'object') {
    return { loaded: false, signedToday: false, days: [] }
  }
  const d = obj.data
  let todaySignTime: number | undefined
  const days: CheckinDayItem[] = Array.isArray(d.signInfoList)
    ? d.signInfoList.map((item) => {
        const isToday = Boolean(item.today)
        if (isToday && typeof item.signTime === 'number' && item.signTime > 0) {
          todaySignTime = item.signTime
        }
        const day: CheckinDayItem = {
          label: typeof item.dayText === 'string' && item.dayText ? item.dayText : '',
          signed: Boolean(item.sign),
          isToday,
        }
        if (typeof item.songCoverUrl === 'string' && item.songCoverUrl.trim()) {
          day.coverUrl = item.songCoverUrl.trim()
        }
        return day
      })
    : []
  const todayItem = days.find((day) => day.isToday)
  const signedToday = todayItem ? todayItem.signed : /查看/.test(d.btnText ?? '')
  const text = (typeof d.subText === 'string' && d.subText.trim())
    ? d.subText.trim()
    : (typeof d.text === 'string' && d.text.trim())
      ? d.text.trim()
      : undefined
  const out: {
    loaded: boolean
    signedToday: boolean
    text?: string
    todaySignTime?: number
    days: CheckinDayItem[]
  } = {
    loaded: days.length > 0,
    signedToday,
    text,
    days,
  }
  if (todaySignTime !== undefined) out.todaySignTime = todaySignTime
  return out
}

export function findTodayCheckinRecord(
  raw: unknown,
  now = new Date(),
): { recordId: number; dayTime: number; songCover?: string } | null {
  const obj = raw as {
    code?: number
    data?: Array<{
      recordId?: number
      dayTime?: number
      time?: number
      songCover?: string | null
      today?: boolean
    }>
  } | null
  if (!obj || obj.code !== 200 || !Array.isArray(obj.data)) return null
  const todayKey = getTodaySigninKey(now)
  for (const item of obj.data) {
    if (!item || typeof item !== 'object') continue
    const ts =
      typeof item.dayTime === 'number' && item.dayTime > 0
        ? item.dayTime
        : typeof item.time === 'number' && item.time > 0
          ? item.time
          : 0
    const isMatch = item.today === true || (ts > 0 && getTodaySigninKey(new Date(ts)) === todayKey)
    if (!isMatch) continue
    return {
      recordId: typeof item.recordId === 'number' && item.recordId > 0 ? item.recordId : 0,
      dayTime: ts,
      songCover:
        typeof item.songCover === 'string' && item.songCover.trim()
          ? item.songCover.trim()
          : undefined,
    }
  }
  return null
}

async function ncmPcPost<T = unknown>(
  eapiPath: string,
  payload: Record<string, unknown> = {},
): Promise<T | null> {
  if (window.electronAPI?.neteaseEapiPost) {
    try {
      const res = await window.electronAPI.neteaseEapiPost(
        'interface.music.163.com',
        eapiPath,
        payload,
        { os: 'pc' },
      )
      return (res as T) ?? null
    } catch {
      return null
    }
  }
  const weapiPath = eapiPath.startsWith('/eapi/')
    ? `/weapi/${eapiPath.slice('/eapi/'.length)}`
    : eapiPath
  try {
    return await weapiPost<T>(weapiPath, payload, { os: 'pc', appver: '2.10.11.201538' })
  } catch {
    return null
  }
}

async function claimEligibleSignLotteries(longestStreak: number): Promise<number> {
  const cfg = await ncmPcPost('/eapi/pointmall/user/sign/config', {})
  const lotteries = parseSignLotteries(cfg, longestStreak)
  let claimed = 0
  for (const item of lotteries) {
    if (item.claimed || item.lotteryId <= 0 || longestStreak < item.day) continue
    const res = await ncmPcPost<{ code?: number; data?: unknown }>(
      '/eapi/pointmall/user/sign/lottery/get',
      { userLotteryId: item.lotteryId },
    )
    if (res?.code === 200 && res.data !== null && res.data !== false && res.data !== undefined) {
      claimed++
    }
  }
  return claimed
}

export function parseVinylCheckinDetail(raw: unknown): VinylCheckinDetail | null {
  const obj = raw as {
    code?: number
    data?: {
      time?: number
      wishWords?: string
      wishUserNickname?: string | null
      monthCheckInTotalDay?: number
      monthCheckInPrizList?: Array<{
        prizeId?: number
        day?: number
        prizeShowName?: string
        showSubTitle?: string
        unitNum?: number
        userPrizeRecordId?: number
      }>
      monthCheckInPrizeList?: Array<{
        prizeId?: number
        day?: number
        prizeShowName?: string
        showSubTitle?: string
        unitNum?: number
        userPrizeRecordId?: number
      }>
      jumpUrl?: string
      songInfo?: {
        songId?: number
        songName?: string
        artistName?: string
        album?: string
        cover?: string
        artistIds?: number[]
      } | null
    } | null
  } | null
  if (!obj || obj.code !== 200 || !obj.data || typeof obj.data !== 'object') return null
  const d = obj.data
  const rawPrizes = Array.isArray(d.monthCheckInPrizList)
    ? d.monthCheckInPrizList
    : Array.isArray(d.monthCheckInPrizeList)
      ? d.monthCheckInPrizeList
      : []
  const prizes: VinylCheckinPrize[] = rawPrizes
    .filter((p) => typeof p?.day === 'number' && p.day > 0)
    .map((p) => ({
      prizeId: typeof p.prizeId === 'number' ? p.prizeId : 0,
      day: p.day ?? 0,
      prizeShowName: typeof p.prizeShowName === 'string' ? p.prizeShowName : '',
      showSubTitle: typeof p.showSubTitle === 'string' ? p.showSubTitle : '',
      unitNum: typeof p.unitNum === 'number' ? p.unitNum : 0,
      claimed: typeof p.userPrizeRecordId === 'number' && p.userPrizeRecordId > 0,
    }))
    .sort((a, b) => a.day - b.day)

  let song: VinylCheckinDetail['song']
  const si = d.songInfo
  if (si && typeof si.songId === 'number' && si.songId > 0 && si.songName) {
    const artistNames = (si.artistName ?? '')
      .split(/\s*[/、,]\s*/)
      .map((s) => s.trim())
      .filter(Boolean)
    const ar = artistNames.map((name, idx) => ({
      id: Array.isArray(si.artistIds) ? (si.artistIds[idx] ?? 0) : 0,
      name,
    }))
    song = {
      id: si.songId,
      name: si.songName,
      ar: ar.length > 0 ? ar : undefined,
      al: si.album || si.cover ? { id: 0, name: si.album ?? '', picUrl: si.cover } : undefined,
    }
  }

  const jumpUrl =
    typeof d.jumpUrl === 'string' && /^https?:\/\//i.test(d.jumpUrl.trim())
      ? d.jumpUrl.trim()
      : undefined

  return {
    time: typeof d.time === 'number' && d.time > 0 ? d.time : Date.now(),
    wishWords: typeof d.wishWords === 'string' ? d.wishWords.trim() : '',
    wishUserNickname:
      typeof d.wishUserNickname === 'string' && d.wishUserNickname.trim()
        ? d.wishUserNickname.trim()
        : undefined,
    monthCheckInTotalDay:
      typeof d.monthCheckInTotalDay === 'number' && d.monthCheckInTotalDay >= 0
        ? d.monthCheckInTotalDay
        : undefined,
    prizes,
    jumpUrl,
    song,
  }
}

export async function getVinylCheckinDetail(signDayTime = Date.now()): Promise<VinylCheckinDetail> {
  const [listRaw, signInfoRaw] = await Promise.all([
    ncmPcPost('/eapi/vipnewcenter/app/level/user/checkin/history/list', {}),
    ncmPcPost('/eapi/vipnewcenter/app/user/sign/info', {}),
  ])
  const todayRec =
    findTodayCheckinRecord(listRaw) ?? findTodayCheckinRecord(signInfoRaw)

  let payload: Record<string, unknown>
  if (todayRec && todayRec.recordId > 0) {
    payload = { type: '2', recordId: String(todayRec.recordId) }
  } else {
    const d = new Date(signDayTime)
    const targetMs = todayRec?.dayTime || new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    payload = { type: '1', signDayTime: String(targetMs) }
  }

  const res = await ncmPcPost('/eapi/vipnewcenter/app/level/user/checkin/history/detail', payload)
  const obj = res as { code?: number; message?: string; msg?: string } | null
  if (obj?.code === 301) throw new Error('NEED_LOGIN')
  const parsed = parseVinylCheckinDetail(res)
  if (!parsed) throw new Error(obj?.message || obj?.msg || '获取乐签详情失败')
  return parsed
}

export async function getCheckinOverview(uid: number): Promise<CheckinOverview> {
  const localDailySigned = isSignedInToday(uid)
  const localVinylSigned = isVinylSignedInToday(uid)

  const [calendarRaw, configRaw, musicRaw] = await Promise.all([
    ncmPcPost('/eapi/pointmall/sign/calendar', {}),
    ncmPcPost('/eapi/pointmall/user/sign/config', {}),
    ncmPcPost('/eapi/vipnewcenter/app/minidesk/music/sign/pc', { type: 0 }),
  ])

  const calendar = parseSignCalendar(calendarRaw)
  const dailySigned = calendar.loaded ? calendar.signedToday : localDailySigned
  if (calendar.loaded) {
    if (dailySigned) markSignedInToday(uid)
    else clearSignedInToday(uid)
  }

  const parsedLotteries = parseSignLotteries(configRaw, calendar.longestStreak)
  const dailyMilestones: CheckinMilestoneItem[] = parsedLotteries.length > 0
    ? parsedLotteries.map((item) => ({
        day: item.day,
        claimed: item.claimed,
        reached: item.reached,
      }))
    : [3, 7, 28].map((day) => ({
        day,
        claimed: false,
        reached: calendar.longestStreak >= day,
      }))

  let dailyRewardHint: string | undefined
  if (calendar.loaded) {
    const nextUnclaimed = dailyMilestones.find((m) => !m.claimed && m.day > calendar.currentStreak)
    if (nextUnclaimed) {
      dailyRewardHint = `再连签 ${nextUnclaimed.day - calendar.currentStreak} 天可领奖`
    } else if (calendar.signedToday && calendar.currentStreak > 0) {
      dailyRewardHint = `已连续签到 ${calendar.currentStreak} 天`
    } else if (calendar.signedToday) {
      dailyRewardHint = '今日已完成签到'
    }
  }

  const music = parseMusicSignStatus(musicRaw)
  const vinylSigned = music.loaded ? music.signedToday : localVinylSigned
  if (music.loaded) {
    if (vinylSigned) markVinylSignedInToday(uid)
    else clearVinylSignedInToday(uid)
  }

  const todayFromStatus = music.days.find((day) => day.isToday)?.coverUrl
  let vinylTodayCover: string | undefined = todayFromStatus
  if (music.loaded && vinylSigned && !vinylTodayCover) {
    const listRaw = await ncmPcPost('/eapi/vipnewcenter/app/level/user/checkin/history/list', {})
    const todayRec = findTodayCheckinRecord(listRaw)
    if (todayRec?.songCover) {
      vinylTodayCover = todayRec.songCover
    } else {
      const detail = await getVinylCheckinDetail(todayRec?.dayTime || music.todaySignTime || Date.now()).catch(
        () => null,
      )
      vinylTodayCover = detail?.song?.al?.picUrl
    }
  }

  const vinylRecentDays = music.days.length > 0
    ? music.days.map((day) =>
        day.isToday && vinylTodayCover ? { ...day, coverUrl: vinylTodayCover } : day,
      )
    : buildDefaultDaySlots(new Date(), vinylSigned)

  return {
    dailyLoaded: calendar.loaded,
    dailySigned,
    dailyStreakDays: calendar.loaded ? calendar.currentStreak : undefined,
    dailyRewardHint,
    dailyMilestones,
    vinylLoaded: music.loaded,
    vinylSigned,
    vinylText: music.text,
    vinylRecentDays,
    vinylTodayCover,
  }
}

export async function dailySignin(): Promise<{ ok: boolean; alreadySigned?: boolean; message: string }> {
  const res = await ncmPcPost<{
    code?: number
    message?: string
    msg?: string
    data?: { sign?: boolean }
  }>('/eapi/pointmall/user/sign', {})
  if (res?.code === 301) throw new Error('NEED_LOGIN')

  if (res?.code === 200 && res.data?.sign === true) {
    const calRaw = await ncmPcPost('/eapi/pointmall/sign/calendar', {})
    const cal = parseSignCalendar(calRaw)
    const claimed = cal.loaded ? await claimEligibleSignLotteries(cal.longestStreak) : 0
    return {
      ok: true,
      alreadySigned: true,
      message: claimed > 0 ? '签到成功，奖励已领取' : '签到成功',
    }
  }

  const errMsg = res?.message || res?.msg || ''
  if (res?.code === -2 || /已签到|重复/.test(errMsg)) {
    return { ok: true, alreadySigned: true, message: errMsg || '今日已签到' }
  }
  return {
    ok: false,
    alreadySigned: false,
    message: errMsg || '签到失败，请稍后重试',
  }
}

export async function vinylCheckin(): Promise<{
  ok: boolean
  alreadySigned?: boolean
  message: string
}> {
  const res = await ncmPcPost<{ code?: number; message?: string; msg?: string; data?: unknown }>(
    '/eapi/vip-center-bff/task/sign',
    {},
  )
  if (res?.code === 301) throw new Error('NEED_LOGIN')

  const ok = res?.code === 200 && res.data !== null && res.data !== false && res.data !== undefined
  if (ok) {
    const detail = await getVinylCheckinDetail(Date.now()).catch(() => null)
    const songName = detail?.song?.name
    return {
      ok: true,
      alreadySigned: true,
      message: songName ? `打卡成功，今日歌曲：${songName}` : '黑胶乐签打卡成功',
    }
  }

  const errMsg = res?.message || res?.msg || ''
  if (res?.code === -2 || /已打卡|已签到|重复/.test(errMsg)) {
    return { ok: true, alreadySigned: true, message: errMsg || '今日已完成黑胶乐签' }
  }
  return {
    ok: false,
    alreadySigned: false,
    message: errMsg || '黑胶乐签打卡失败',
  }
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
