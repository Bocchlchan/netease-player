import { clientApiPost, sendPlaybackWeblog, uploadNosImage, weapiPost } from './client'
import type {
  Album,
  Artist,
  DjRadio,
  PlayRecordRankItem,
  PlaylistSummary,
  RecentPlayItem,
  Song,
} from './types'

interface LibraryPage<T> {
  code: number
  data?: T[]
  playlist?: T[]
  count?: number
  more?: boolean
  hasMore?: boolean
}

async function collectPages<T extends { id?: number; songId?: number; simpleSong?: Song }>(
  limit: number, read: (offset: number) => Promise<LibraryPage<T>>,
): Promise<T[]> {
  const items: T[] = []
  const seen = new Set<number>()
  let offset = 0
  while (true) {
    const page = await read(offset)
    if (page.code !== 200) throw new Error(`资料库加载失败 (${page.code})`)
    const rows = page.data ?? page.playlist ?? []
    if (!rows.length) break
    const previous = items.length
    for (const row of rows) {
      const id = row.id ?? row.songId ?? row.simpleSong?.id
      if (id == null || seen.has(id)) continue
      seen.add(id)
      items.push(row)
    }
    offset += rows.length
    if (previous === items.length) break
    const more = page.hasMore ?? page.more ??
      (page.count != null ? offset < page.count : rows.length === limit)
    if (!more) break
  }
  return items
}

export function getUserPlaylists(uid: number): Promise<PlaylistSummary[]> {
  return collectPages<PlaylistSummary>(100, (offset) =>
    weapiPost('/weapi/user/playlist', { uid, offset, limit: 100, includeVideo: true }))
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

export async function getHistoryRecommendDates(): Promise<string[]> {
  type DatesResp = { code?: number; data?: { dates?: string[] } }
  const data = await weapiPost<DatesResp>('/weapi/discovery/recommend/songs/history/recent', {})
    .catch(() => null)
  const resolved =
    data ??
    (window.electronAPI?.neteaseEapiPost
      ? ((await window.electronAPI
          .neteaseEapiPost(
            'interface3.music.163.com',
            '/eapi/discovery/recommend/songs/history/recent',
            {},
            { os: 'android', appver: '9.2.70', osver: '14' },
          )
          .catch(() => null)) as DatesResp | null)
      : null)
  if (resolved?.code === 301) throw new Error('NEED_LOGIN')
  const raw = resolved?.data?.dates ?? []
  return Array.from(
    new Set(raw.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)),
  )
}

export async function getHistoryRecommendSongs(date: string): Promise<Song[]> {
  type HistorySongsResp = {
    code?: number
    data?: { songs?: Song[]; dailySongs?: Song[] }
  }
  const data = await weapiPost<HistorySongsResp>(
    '/weapi/discovery/recommend/songs/history/detail',
    { date },
  ).catch(() => null)
  const resolved =
    data ??
    (window.electronAPI?.neteaseEapiPost
      ? ((await window.electronAPI
          .neteaseEapiPost(
            'interface3.music.163.com',
            '/eapi/discovery/recommend/songs/history/detail',
            { date },
            { os: 'android', appver: '9.2.70', osver: '14' },
          )
          .catch(() => null)) as HistorySongsResp | null)
      : null)
  if (resolved?.code === 301) throw new Error('NEED_LOGIN')
  return resolved?.data?.songs ?? resolved?.data?.dailySongs ?? []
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

export interface CloudLibraryResult {
  songs: Song[]
  count: number
  usedBytes: number
  maxBytes: number
  addTimeBySongId: Record<number, number>
}

type CloudEntry = { addTime?: number; songId?: number; simpleSong?: Song }
type CloudPage = LibraryPage<CloudEntry> & { size?: string | number; maxSize?: string | number }

export async function getCloudLibrary(): Promise<CloudLibraryResult> {
  const data = await weapiPost<CloudPage>('/weapi/v1/cloud/get', { offset: 0, limit: 100 })
  const entries = await collectPages<CloudEntry>(100, async (offset) =>
    offset === 0 ? data : weapiPost<CloudPage>('/weapi/v1/cloud/get', { offset, limit: 100 }))
  const songs: Song[] = []
  const addTimeBySongId: Record<number, number> = {}
  for (const item of entries) {
    if (!item.simpleSong) continue
    songs.push(item.simpleSong)
    const addTime = Number(item.addTime)
    if (Number.isFinite(addTime) && addTime > 0) {
      addTimeBySongId[item.simpleSong.id] = addTime
    }
  }
  const usedBytes = Number(data.size ?? 0)
  const maxBytes = Number(data.maxSize ?? 0)
  return {
    songs,
    count: Number.isFinite(Number(data.count)) ? Number(data.count) : songs.length,
    usedBytes: Number.isFinite(usedBytes) && usedBytes >= 0 ? usedBytes : 0,
    maxBytes: Number.isFinite(maxBytes) && maxBytes >= 0 ? maxBytes : 0,
    addTimeBySongId,
  }
}

export async function getPlayRecordItems(
  uid: number,
  type: 0 | 1 = 1,
): Promise<PlayRecordRankItem[]> {
  const data = await weapiPost<{
    code: number
    weekData?: Array<{ song?: Song; playCount?: number; score?: number }>
    allData?: Array<{ song?: Song; playCount?: number; score?: number }>
  }>('/weapi/v1/play/record', { uid, type })
  const list = type === 1 ? data.weekData : data.allData
  return (list ?? [])
    .filter((item): item is { song: Song; playCount?: number; score?: number } => Boolean(item?.song?.id))
    .map((item) => ({
      song: item.song,
      playCount: typeof item.playCount === 'number' ? item.playCount : 0,
      score: typeof item.score === 'number' ? item.score : 0,
    }))
}

export async function getPlayRecord(uid: number, type: 0 | 1 = 1): Promise<Song[]> {
  const items = await getPlayRecordItems(uid, type)
  return items.map((item) => item.song)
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
      id,
      type: 'song',
      mainsite: '1',
      mainsiteWeb: '1',
      content: sourceId ? `id=${sourceId}` : '',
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
      id,
      source: 'list',
      sourceId,
      time: Math.max(1, Math.round(timeSec)),
      type: 'song',
      wifi: 0,
      mainsite: '1',
      mainsiteWeb: '1',
      content: sourceId ? `id=${sourceId}` : '',
    },
  })
}

export function getSubAlbums(): Promise<Album[]> {
  return collectPages<Album>(50, (offset) =>
    weapiPost('/weapi/album/sublist', { offset, limit: 50, total: true }))
}

export function getSubArtists(): Promise<Artist[]> {
  return collectPages<Artist>(50, (offset) =>
    weapiPost('/weapi/artist/sublist', { offset, limit: 50, total: true }))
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

export async function trashFmSong(songId: number, timeSec = 25): Promise<boolean> {
  const data = await weapiPost<{ code: number }>('/weapi/radio/trash/add', {
    songId,
    alg: 'RT',
    time: timeSec > 0 ? Math.round(timeSec) : 25,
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

export async function matchCloudSong(
  userId: number,
  songId: number,
  adjustSongId: number,
): Promise<boolean> {
  const data = await weapiPost<{ code: number; message?: string; msg?: string }>(
    '/weapi/cloud/user/song/match',
    {
      userId,
      songId,
      adjustSongId,
    },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  if (data.code !== 200) {
    throw new Error(data.message || data.msg || '匹配云盘歌曲失败')
  }
  return true
}

export async function updatePlaylistOrder(playlistIds: number[]): Promise<boolean> {
  const data = await clientApiPost<{ code?: number; message?: string }>(
    '/api/playlist/order/update',
    { ids: JSON.stringify(playlistIds) },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function updatePlaylistTrackOrder(
  playlistId: number,
  trackIds: number[],
): Promise<boolean> {
  const data = await clientApiPost<{ code?: number; message?: string }>(
    '/api/v1/playlist/manipulate/tracks',
    { pid: playlistId, trackIds: JSON.stringify(trackIds), op: 'update' },
  )
  if (data.code === 301) throw new Error('NEED_LOGIN')
  return data.code === 200
}

export async function updatePlaylistCover(
  playlistId: number,
  dataUrl: string,
  ext: 'jpg' | 'png',
  imgSize: number,
  imgX = 0,
  imgY = 0,
): Promise<string> {
  const docId = await uploadNosImage('cover', dataUrl, ext)
  const op = `${Math.round(imgX)}y${Math.round(imgY)}y${Math.round(imgSize)}y${Math.round(imgSize)}`
  const opRes = await weapiPost<{ code?: number; id?: string | number; url?: string }>(
    `/weapi/upload/img/op?id=${encodeURIComponent(docId)}&op=${op}`,
    { id: docId, op },
    { os: 'pc' },
  )
  if (opRes?.code !== 200) throw new Error('裁切封面失败')
  const imgId = String(opRes.id ?? docId)
  const commit = await clientApiPost<{
    code?: number
    message?: string
    data?: { url?: string }
  }>('/api/playlist/cover/update', { id: playlistId, coverImgId: imgId })
  if (commit?.code === 301) throw new Error('NEED_LOGIN')
  if (commit?.code !== 200) throw new Error(commit?.message || '更新歌单封面失败')
  return commit.data?.url || opRes.url || ''
}
