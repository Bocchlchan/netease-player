import { sendPlaybackWeblog, weapiPost } from './client'
import type {
  Album,
  Artist,
  DjRadio,
  DynamicEventItem,
  PlaylistSummary,
  PrivateMsgConversation,
  PrivateMsgItem,
  ReceivedCommentNotice,
  RecentPlayItem,
  Song,
  UserDetailInfo,
  UserFollowPageResult,
  UserPersonalRelationPrivacy,
  UserProfile,
} from './types'

export async function getLoginQrKey(): Promise<string> {
  const data = await weapiPost<{ code: number; unikey?: string }>(
    '/weapi/login/qrcode/unikey',
    { type: 1 },
  )
  if (!data.unikey) {
    throw new Error('获取登录二维码失败')
  }
  return data.unikey
}

export async function checkLoginQr(key: string): Promise<{ code: number; message?: string }> {
  return weapiPost<{ code: number; message?: string }>('/weapi/login/qrcode/client/login', {
    key,
    type: 1,
  })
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

export async function getUserFollowsPage(
  uid: number,
  limit = 30,
  offset = 0,
  options?: { checkPrivacy?: boolean },
): Promise<UserFollowPageResult> {
  const [privacy, data] = await Promise.all([
    options?.checkPrivacy && offset === 0
      ? getUserPersonalRelationPrivacy(uid)
      : Promise.resolve(null),
    weapiPost<{
      code?: number
      message?: string
      msg?: string
      follow?: UserProfile[]
      more?: boolean
    }>(`/weapi/user/getfollows/${uid}`, { offset, limit, order: true }, { os: 'pc', appver: '2.10.11.201538' }),
  ])
  if (privacy?.canSeeFansOrFollows === false) {
    return {
      users: [],
      more: false,
      privacyBlocked: true,
      privacyMessage: privacy.privacyMessage,
    }
  }
  if (data.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (data.code !== 200) {
    const errMsg = data.message || data.msg || ''
    if (isPrivacyErrorCodeOrMessage(data.code, errMsg)) {
      return {
        users: [],
        more: false,
        privacyBlocked: true,
        privacyMessage: errMsg || '由于对方隐私设置，关注列表不可见',
      }
    }
    throw new Error(errMsg || '加载关注列表失败')
  }
  return {
    users: data.follow ?? [],
    more: Boolean(data.more),
  }
}

export async function getUserFollowedsPage(
  uid: number,
  limit = 30,
  offset = 0,
  options?: { checkPrivacy?: boolean },
): Promise<UserFollowPageResult> {
  const [privacy, data] = await Promise.all([
    options?.checkPrivacy && offset === 0
      ? getUserPersonalRelationPrivacy(uid)
      : Promise.resolve(null),
    weapiPost<{
      code?: number
      message?: string
      msg?: string
      followeds?: UserProfile[]
      more?: boolean
    }>(
      `/weapi/user/getfolloweds/${uid}`,
      { userId: uid, time: '0', limit, offset, getcounts: 'true' },
      { os: 'pc', appver: '2.10.11.201538' },
    ),
  ])
  if (privacy?.canSeeFansOrFollows === false) {
    return {
      users: [],
      more: false,
      privacyBlocked: true,
      privacyMessage: privacy.privacyMessage,
    }
  }
  if (data.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (data.code !== 200) {
    const errMsg = data.message || data.msg || ''
    if (isPrivacyErrorCodeOrMessage(data.code, errMsg)) {
      return {
        users: [],
        more: false,
        privacyBlocked: true,
        privacyMessage: errMsg || '由于对方隐私设置，粉丝列表不可见',
      }
    }
    throw new Error(errMsg || '加载粉丝列表失败')
  }
  return {
    users: data.followeds ?? [],
    more: Boolean(data.more),
  }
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

export async function getUserPlaylists(uid: number): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; playlist?: PlaylistSummary[] }>(
    '/weapi/user/playlist',
    { uid, offset: 0, limit: 100, includeVideo: true },
  )
  return data.playlist ?? []
}

export async function getLikedSongIds(uid: number): Promise<number[]> {
  const data = await weapiPost<{ code: number; ids?: number[] }>('/weapi/song/like/get', { uid })
  return data.ids ?? []
}

export async function toggleLikeSong(
  id: number,
  like: boolean,
  userId?: number,
): Promise<boolean> {
  const payload = {
    trackId: String(id),
    ...(userId ? { userid: String(userId) } : {}),
    like,
  }
  let res: { code?: number; message?: string; msg?: string } | null = null
  try {
    if (window.electronAPI?.neteaseEapiPost) {
      res = (await window.electronAPI.neteaseEapiPost(
        'interface.music.163.com',
        '/eapi/song/like',
        payload,
      )) as { code?: number; message?: string; msg?: string }
    } else {
      res = await weapiPost<{ code?: number; message?: string; msg?: string }>(
        '/weapi/song/like',
        payload,
      )
    }
  } catch {
    res = null
  }
  if (res?.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (res?.code === 200) {
    return true
  }

  const fallback = await weapiPost<{ code?: number; message?: string; msg?: string }>(
    '/weapi/radio/like',
    {
      alg: 'itembased',
      trackId: id,
      like,
      time: 3,
    },
  )
  if (fallback.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (fallback.code === 200) {
    return true
  }
  const errMsg =
    fallback.message || fallback.msg || res?.message || res?.msg || '操作过于频繁，请稍后再试'
  throw new Error(errMsg)
}

export async function toggleSubscribePlaylist(id: number, subscribe: boolean): Promise<boolean> {
  const path = subscribe ? '/weapi/playlist/subscribe' : '/weapi/playlist/unsubscribe'
  const data = await weapiPost<{ code: number }>(path, { id })
  return data.code === 200
}

export async function toggleSubscribeAlbum(id: number, subscribe: boolean): Promise<boolean> {
  const path = subscribe ? '/weapi/album/sub' : '/weapi/album/unsub'
  const data = await weapiPost<{ code: number; message?: string }>(path, { id })
  if (data.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (data.code !== 200) {
    throw new Error(data.message || (subscribe ? '收藏专辑失败' : '取消收藏专辑失败'))
  }
  return true
}

export async function toggleFollowArtist(id: number, follow: boolean): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>(
    follow ? '/weapi/artist/sub' : '/weapi/artist/unsub',
    {
      artistId: id,
      artistIds: JSON.stringify([id]),
    },
  )
  if (data.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (data.code !== 200) {
    throw new Error(data.message || (follow ? '关注艺人失败' : '取消关注失败'))
  }
  return true
}

export async function getDailyRecommendSongs(): Promise<Song[]> {
  const data = await weapiPost<{
    code: number
    data?: { dailySongs?: Song[] }
  }>('/weapi/v3/discovery/recommend/songs', { total: true, offset: 0, limit: 30 })
  return data.data?.dailySongs ?? []
}

export async function getIntelligenceList(songId: number, playlistId: number): Promise<Song[]> {
  const data = await weapiPost<{
    code: number | string
    message?: string | null
    data?: Array<Song & { songInfo?: Song }>
  }>('/weapi/playmode/intelligence/list', {
    songId,
    playlistId,
    startMusicId: songId,
    type: 'fromPlayOne',
    count: 1,
  })
  const code = Number(data.code)
  if (code === 301) {
    throw new Error('NEED_LOGIN')
  }
  if (code !== 200) {
    throw new Error(data.message || `心动模式接口异常 (${data.code})`)
  }
  return (data.data ?? [])
    .map((item) => item.songInfo ?? (item.id && item.name ? item : undefined))
    .filter((s): s is Song => Boolean(s))
}

export async function getCloudSongs(limit = 100, offset = 0): Promise<Song[]> {
  const data = await weapiPost<{
    code: number
    data?: Array<{ simpleSong?: Song }>
  }>('/weapi/v1/cloud/get', { offset, limit })
  return (data.data ?? []).map((item) => item.simpleSong).filter((s): s is Song => Boolean(s))
}

export async function getPlayRecord(uid: number, type: 0 | 1 = 1): Promise<Song[]> {
  const data = await weapiPost<{
    code: number
    weekData?: Array<{ song: Song }>
    allData?: Array<{ song: Song }>
  }>('/weapi/v1/play/record', { uid, type })
  const list = type === 1 ? data.weekData : data.allData
  return (list ?? []).map((item) => item.song).filter(Boolean)
}

export async function getRecentPlayedSongs(limit = 100): Promise<RecentPlayItem[]> {
  const safeLimit = Math.min(300, Math.max(1, limit))
  type RawRecentResp = {
    code?: number
    data?: {
      list?: Array<{ data?: Song; playTime?: number }>
    }
  }
  const parseList = (resp?: RawRecentResp | null): RecentPlayItem[] =>
    (resp?.data?.list ?? [])
      .filter((item): item is { data: Song; playTime?: number } => Boolean(item?.data?.id))
      .map((item) => ({
        song: item.data,
        playTime: typeof item.playTime === 'number' ? item.playTime : 0,
      }))

  try {
    const data = await weapiPost<RawRecentResp>('/weapi/play-record/song/list', {
      limit: safeLimit,
    })
    const items = parseList(data)
    if (items.length > 0 || !window.electronAPI?.neteaseEapiPost) {
      return items
    }
  } catch {
    if (!window.electronAPI?.neteaseEapiPost) {
      return []
    }
  }

  try {
    const eapiData = (await window.electronAPI.neteaseEapiPost(
      'interface3.music.163.com',
      '/eapi/play-record/song/list',
      { limit: safeLimit },
    )) as RawRecentResp
    return parseList(eapiData)
  } catch {
    return []
  }
}

export async function reportPlayStart(id: number, sourceId = ''): Promise<boolean> {
  if (!id || id < 0) return false
  return sendPlaybackWeblog({
    action: 'startplay',
    json: {
      id: String(id),
      type: 'song',
      mainsite: '1',
      mainsiteWeb: '1',
      content: `id=${sourceId}`,
    },
  })
}

export async function scrobblePlayRecord(
  id: number,
  sourceId = '',
  timeSec = 30,
): Promise<boolean> {
  if (!id || id < 0) return false
  return sendPlaybackWeblog({
    action: 'play',
    json: {
      download: 0,
      end: 'playend',
      id: String(id),
      source: 'list',
      sourceId,
      time: Math.max(1, Math.round(timeSec)),
      type: 'song',
      wifi: 0,
      mainsite: '1',
      mainsiteWeb: '1',
      content: `id=${sourceId}`,
    },
  })
}

export async function getSubAlbums(limit = 50, offset = 0): Promise<Album[]> {
  const data = await weapiPost<{ code: number; data?: Album[] }>('/weapi/album/sublist', {
    offset,
    limit,
    total: true,
  })
  return data.data ?? []
}

export async function getSubArtists(limit = 50, offset = 0): Promise<Artist[]> {
  const data = await weapiPost<{ code: number; data?: Artist[] }>('/weapi/artist/sublist', {
    offset,
    limit,
    total: true,
  })
  return data.data ?? []
}

export async function getSubDjRadios(limit = 50, offset = 0): Promise<DjRadio[]> {
  const data = await weapiPost<{ code: number; djRadios?: DjRadio[] }>(
    '/weapi/djradio/get/subed',
    { offset, limit, total: true },
  )
  return data.djRadios ?? []
}

export async function toggleSubscribeDjRadio(id: number, subscribe: boolean): Promise<boolean> {
  const path = subscribe ? '/weapi/djradio/sub' : '/weapi/djradio/unsub'
  const data = await weapiPost<{ code: number; message?: string }>(path, { id })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || (subscribe ? '订阅电台失败' : '取消订阅失败'))
  return true
}

export async function shareResourceToDynamic(
  id: number,
  type: 'song' | 'playlist' | 'album' | 'djradio' | 'mv',
  msg: string,
): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/share/friends/resource', {
    id,
    type,
    msg,
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '转发到动态失败')
  return true
}

export async function createPlaylist(name: string, privacy = false): Promise<PlaylistSummary | null> {
  const data = await weapiPost<{ code: number; message?: string; playlist?: PlaylistSummary }>(
    '/weapi/playlist/create',
    {
      name,
      privacy: privacy ? '10' : '0',
      type: 'NORMAL',
    },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '新建歌单失败')
  return data.playlist ?? null
}

export async function updatePlaylistMeta(
  id: number,
  name: string,
  desc: string,
  tags: string[],
): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/batch', {
    '/api/playlist/update/name': JSON.stringify({ id, name }),
    '/api/playlist/desc/update': JSON.stringify({ id, desc }),
    '/api/playlist/tags/update': JSON.stringify({ id, tags: tags.join(';') }),
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '更新歌单信息失败')
  return true
}

export async function deletePlaylist(id: number): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/playlist/remove', {
    ids: `[${id}]`,
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '删除歌单失败')
  return true
}

export async function manipulatePlaylistTracks(
  op: 'add' | 'del',
  pid: number,
  trackIds: number[],
): Promise<boolean> {
  const data = await weapiPost<{
    code: number
    message?: string
    body?: { code?: number; message?: string }
  }>('/weapi/playlist/manipulate/tracks', {
    op,
    pid,
    trackIds: JSON.stringify(trackIds),
    imme: 'true',
  })
  if (data.code === 301 || data.body?.code === 301) throw new Error('NEED_LOGIN')
  const innerCode = data.body?.code ?? data.code
  if (innerCode !== 200 && innerCode !== 502) {
    throw new Error(data.body?.message || data.message || (op === 'add' ? '收藏到歌单失败' : '从歌单移除失败'))
  }
  return true
}

export async function trashFmSong(songId: number): Promise<boolean> {
  const data = await weapiPost<{ code: number }>('/weapi/radio/trash/add', {
    songId,
    alg: 'RT',
    time: 25,
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function deleteCloudSong(songIds: number[]): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/cloud/del', {
    songIds: JSON.stringify(songIds),
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '删除云盘歌曲失败')
  return true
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

export async function getFollowingEvents(
  pagesize = 25,
  lasttime = -1,
): Promise<{ events: DynamicEventItem[]; lasttime: number; more: boolean }> {
  const data = await weapiPost<{
    code: number
    event?: DynamicEventItem[]
    lasttime?: number
    more?: boolean
  }>('/weapi/v1/event/get', {
    pagesize,
    lasttime,
  })
  return {
    events: data.event ?? [],
    lasttime: data.lasttime ?? -1,
    more: Boolean(data.more),
  }
}

export async function toggleLikeDynamic(threadId: string, like: boolean): Promise<boolean> {
  const data = await weapiPost<{ code: number }>(
    like ? '/weapi/resource/like' : '/weapi/resource/unlike',
    { threadId },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function getPrivateMsgConversations(
  limit = 30,
  offset = 0,
): Promise<PrivateMsgConversation[]> {
  const data = await weapiPost<{ code: number; msgs?: PrivateMsgConversation[] }>(
    '/weapi/msg/private/users',
    { limit, offset, total: true },
  )
  return data.msgs ?? []
}

export async function getPrivateMsgHistory(
  uid: number,
  limit = 30,
  before = 0,
): Promise<PrivateMsgItem[]> {
  const data = await weapiPost<{ code: number; msgs?: PrivateMsgItem[] }>(
    '/weapi/msg/private/history',
    { userId: uid, limit, time: before, total: true },
  )
  return (data.msgs ?? []).slice().reverse()
}

export async function sendPrivateMsg(uid: number, msg: string): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string }>('/weapi/msg/private/send', {
    userIds: `[${uid}]`,
    msg,
    type: 'text',
  })
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) throw new Error(data.message || '发送私信失败')
  return true
}

export async function getReceivedComments(
  uid: number,
  limit = 30,
): Promise<ReceivedCommentNotice[]> {
  const data = await weapiPost<{
    code: number
    comments?: Array<{
      commentId: number
      content: string
      time: number
      user: UserProfile
      beRepliedContent?: string
      resourceInfo?: string
    }>
  }>(`/weapi/v1/user/comments/${uid}`, {
    uid,
    beforeTime: -1,
    limit,
    total: true,
  })
  return (data.comments ?? []).map((item) => {
    let resourceName = ''
    if (item.resourceInfo) {
      try {
        const parsed = JSON.parse(item.resourceInfo) as { name?: string }
        resourceName = parsed.name ?? ''
      } catch {
      }
    }
    return {
      commentId: item.commentId,
      content: item.content,
      time: item.time,
      user: item.user,
      beRepliedContent: item.beRepliedContent,
      resourceName,
    }
  })
}

export async function getAtMeNotices(limit = 30): Promise<DynamicEventItem[]> {
  const data = await weapiPost<{ code: number; forwards?: DynamicEventItem[] }>(
    '/weapi/forwards/get',
    { offset: 0, limit, total: true },
  )
  return data.forwards ?? []
}
