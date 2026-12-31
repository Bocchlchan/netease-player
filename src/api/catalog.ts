import { asRecord, clientApiPost, weapiPost } from './client'
import {
  FM_MODES,
  QUALITY_OPTIONS,
  type Album,
  type Artist,
  type ArtistExtraProfile,
  type AudioMatchItem,
  type AudioQualityLevel,
  type AudioStreamInfo,
  type DjProgramRaw,
  type DjRadio,
  type FeatureSpan,
  type HotSearchItem,
  type LyricSearchSong,
  type MvItem,
  type OfficialSoundEffectItem,
  type PersonalFmModeId,
  type PlaylistDetail,
  type PlaylistSummary,
  type SearchBestMatchResult,
  type SearchSuggestResult,
  type Song,
  type SongAudioFeature,
  type SongChorusRange,
  type UserProfile,
} from './types'

function inferActualLevel(
  requested: AudioQualityLevel,
  serverLevel?: string | null,
  type?: string,
  br = 0,
): string {
  const fmt = (type ?? '').toLowerCase()
  if (fmt === 'mp3' || (br > 0 && br <= 320000 && !['flac', 'alac', 'wav', 'mp4', 'm4a'].includes(fmt))) {
    if (br >= 256000) return 'exhigh'
    if (br >= 160000) return 'higher'
    return 'standard'
  }
  if (serverLevel && QUALITY_OPTIONS.some((q) => q.value === serverLevel)) {
    return serverLevel
  }
  if (br >= 1500000) return 'hires'
  if (br >= 600000) return 'lossless'
  if (br >= 256000) return 'exhigh'
  if (br >= 160000) return 'higher'
  if (br > 0) return 'standard'
  return requested
}

interface SongUrlRespItem {
  id: number
  url: string | null
  br?: number
  level?: string
  type?: string
  size?: number
  sr?: number
  freeTrialInfo?: unknown
  code: number
}

interface SongUrlResp {
  code: number
  data?: SongUrlRespItem[]
}

export function buildSongUrlParams(
  id: number,
  level: AudioQualityLevel = 'exhigh',
): Record<string, unknown> {
  if (level === 'dolby') {
    return {
      ids: JSON.stringify([id]),
      level: 'hires',
      effects: '["dolby"]',
      encodeType: 'mp4',
    }
  }
  const params: Record<string, unknown> = {
    ids: JSON.stringify([id]),
    level,
    encodeType: 'flac',
  }
  if (level === 'sky') {
    params.immerseType = 'c51'
  }
  return params
}

function normalizeSongUrlResult(
  requested: AudioQualityLevel,
  item: SongUrlRespItem | undefined,
) {
  const url = item?.url ? item.url.replace(/^http:\/\//, 'https://') : null
  const br = item?.br ?? 0
  const type = (item?.type ?? '').toUpperCase()
  return {
    url,
    level: inferActualLevel(requested, item?.level, item?.type, br),
    br,
    type,
    size: item?.size ?? 0,
    sr: item?.sr ?? 0,
    isPreview: Boolean(item?.freeTrialInfo),
  }
}

export async function getSongUrl(
  id: number,
  level: AudioQualityLevel = 'exhigh',
): Promise<{ url: string | null; level: string; isPreview: boolean } & AudioStreamInfo> {
  const params = buildSongUrlParams(id, level)
  const data = await weapiPost<SongUrlResp>(
    '/weapi/song/enhance/player/url/v1',
    params,
    level === 'dolby' ? { os: 'pc', appver: '2.10.11.201538' } : undefined,
  )

  let best = normalizeSongUrlResult(level, data.data?.[0])

  const shouldTryEapi =
    Boolean(window.electronAPI?.neteaseEapiPost) &&
    (level === 'sky' || level === 'jymaster' || level === 'jyeffect' || level === 'dolby') &&
    (!best.url || best.isPreview || best.level !== level)

  if (shouldTryEapi && window.electronAPI?.neteaseEapiPost) {
    const profiles = [
      { os: 'pc', useWatchman: false },
      { os: 'android', appver: '9.2.70', osver: '14' },
    ]
    for (const profile of profiles) {
      try {
        const eapiRes = (await window.electronAPI.neteaseEapiPost(
          'interface.music.163.com',
          '/eapi/song/enhance/player/url/v1',
          params,
          profile,
        )) as SongUrlResp
        const candidate = normalizeSongUrlResult(level, eapiRes?.data?.[0])
        if (candidate.url && (!best.url || (!candidate.isPreview && (best.isPreview || candidate.level === level)))) {
          best = candidate
          if (!candidate.isPreview && candidate.level === level) break
        }
      } catch {
      }
    }
  }

  return best
}

export async function getSongAvailableQualities(id: number): Promise<AudioQualityLevel[]> {
  try {
    const res = await weapiPost<{
      code: number
      data?: {
        l?: unknown
        m?: unknown
        h?: unknown
        sq?: unknown
        hr?: unknown
        je?: unknown
        sk?: unknown
        jm?: unknown
        db?: unknown
      }
    }>('/weapi/song/music/detail/get', { songId: id })

    if (res.code === 200 && res.data) {
      const d = res.data
      const list: AudioQualityLevel[] = []
      if (d.l) list.push('standard')
      if (d.m) list.push('higher')
      if (d.h) list.push('exhigh')
      if (d.sq) list.push('lossless')
      if (d.hr) list.push('hires')
      if (d.je) list.push('jyeffect')
      if (d.sk) list.push('sky')
      if (d.jm) list.push('jymaster')
      if (d.db) list.push('dolby')
      if (list.length > 0) return list
    }
  } catch {
  }

  try {
    const detail = await weapiPost<{
      code: number
      songs?: Array<{
        l?: unknown
        m?: unknown
        h?: unknown
        sq?: unknown
        hr?: unknown
      }>
    }>('/weapi/v3/song/detail', {
      c: JSON.stringify([{ id }]),
      ids: JSON.stringify([id]),
    })
    const s = detail.songs?.[0]
    if (s) {
      const list: AudioQualityLevel[] = []
      if (s.l) list.push('standard')
      if (s.m) list.push('higher')
      if (s.h) list.push('exhigh')
      if (s.sq) list.push('lossless')
      if (s.hr) list.push('hires')
      if (list.length > 0) return list
    }
  } catch {
  }

  return ['standard', 'higher', 'exhigh']
}

export async function getLyric(
  id: number,
): Promise<{ lrc: string; tlyric: string; romalrc: string; yrc: string; pureMusic?: boolean }> {
  try {
    const data = await weapiPost<{
      code: number
      pureMusic?: boolean
      nolyric?: boolean
      lrc?: { lyric?: string }
      tlyric?: { lyric?: string }
      romalrc?: { lyric?: string }
      yrc?: { lyric?: string }
    }>('/weapi/song/lyric/v1', {
      id,
      cp: false,
      tv: 0,
      lv: 0,
      rv: 0,
      kv: 0,
      yv: 0,
      ytv: 0,
      yrv: 0,
    })
    if (data.lrc?.lyric || data.yrc?.lyric || data.pureMusic || data.nolyric) {
      let yrc = data.yrc?.lyric ?? ''
      let tlyric = data.tlyric?.lyric ?? ''
      let romalrc = data.romalrc?.lyric ?? ''
      let lrc = data.lrc?.lyric ?? ''
      if (!yrc && !data.pureMusic && !data.nolyric && window.electronAPI?.neteaseEapiPost) {
        try {
          const eapi = (await window.electronAPI.neteaseEapiPost(
            'interface.music.163.com',
            '/eapi/song/lyric/v1',
            { id, cp: false, tv: 0, lv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0 },
            { os: 'pc', useWatchman: false },
          )) as {
            lrc?: { lyric?: string }
            tlyric?: { lyric?: string }
            romalrc?: { lyric?: string }
            yrc?: { lyric?: string }
          } | null
          if (eapi?.yrc?.lyric) yrc = eapi.yrc.lyric
          if (!lrc && eapi?.lrc?.lyric) lrc = eapi.lrc.lyric
          if (!tlyric && eapi?.tlyric?.lyric) tlyric = eapi.tlyric.lyric
          if (!romalrc && eapi?.romalrc?.lyric) romalrc = eapi.romalrc.lyric
        } catch {
        }
      }
      return {
        lrc,
        tlyric,
        romalrc,
        yrc,
        pureMusic: Boolean(data.pureMusic || data.nolyric),
      }
    }
  } catch {
  }

  const fallback = await weapiPost<{
    code: number
    pureMusic?: boolean
    nolyric?: boolean
    lrc?: { lyric?: string }
    tlyric?: { lyric?: string }
    romalrc?: { lyric?: string }
  }>('/weapi/song/lyric', {
    id,
    lv: -1,
    kv: -1,
    tv: -1,
    rv: -1,
  })
  return {
    lrc: fallback.lrc?.lyric ?? '',
    tlyric: fallback.tlyric?.lyric ?? '',
    romalrc: fallback.romalrc?.lyric ?? '',
    yrc: '',
    pureMusic: Boolean(fallback.pureMusic || fallback.nolyric),
  }
}

export async function getSimilarSongs(id: number): Promise<Song[]> {
  const data = await weapiPost<{ code: number; songs?: Song[] }>('/weapi/v1/discovery/simiSong', {
    songid: id,
    limit: 20,
    offset: 0,
  })
  return data.songs ?? []
}

export async function getSimilarPlaylists(id: number): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; playlists?: PlaylistSummary[] }>(
    '/weapi/discovery/simiPlaylist',
    {
      songid: id,
      limit: 10,
      offset: 0,
    },
  )
  return data.playlists ?? []
}

export async function getPersonalizedPlaylists(limit = 17): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; result?: PlaylistSummary[] }>(
    '/weapi/personalized/playlist',
    { limit, total: true, n: 1000 },
  )
  return data.result ?? []
}

export async function getTopPlaylists(limit = 17, offset = 0): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; playlists?: PlaylistSummary[] }>(
    '/weapi/playlist/list',
    { cat: '全部', order: 'hot', offset, total: true, limit },
  )
  return data.playlists ?? []
}

export async function getSongsByIds(ids: number[]): Promise<Song[]> {
  if (ids.length === 0) return []
  const chunks: number[][] = []
  for (let i = 0; i < ids.length; i += 500) {
    chunks.push(ids.slice(i, i + 500))
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      weapiPost<{ code: number; songs?: Song[] }>('/weapi/v3/song/detail', {
        c: JSON.stringify(chunk.map((id) => ({ id }))),
      }).catch(() => ({ code: 500, songs: [] as Song[] })),
    ),
  )
  return results.flatMap((res) => res.songs ?? [])
}

export async function resolveSongList(ids: number[], known: Song[]): Promise<Song[]> {
  const byId = new Map(known.map((song) => [song.id, song]))
  const missing = [...new Set(ids.filter((id) => !byId.has(id)))]
  for (const song of await getSongsByIds(missing)) byId.set(song.id, song)
  return ids.map((id) => byId.get(id)).filter((song): song is Song => Boolean(song))
}

export async function getPlaylistDetail(id: number): Promise<PlaylistDetail | null> {
  const fetchDetail = () =>
    weapiPost<{ code: number; playlist?: PlaylistDetail }>(
      '/weapi/v6/playlist/detail',
      { id, n: 1000, s: 8 },
    )

  let data: { code: number; playlist?: PlaylistDetail }
  try {
    data = await fetchDetail()
    if (!data.playlist) {
      await new Promise((resolve) => setTimeout(resolve, 350))
      data = await fetchDetail()
    }
  } catch (err) {
    await new Promise((resolve) => setTimeout(resolve, 350))
    data = await fetchDetail().catch(() => {
      throw err
    })
  }
  const playlist = data.playlist ?? null
  if (!playlist) return null

  const allTrackIds = (playlist.trackIds ?? []).map((t) => t.id).filter((tid) => tid > 0)
  const initialTracks = playlist.tracks ?? []
  if (allTrackIds.length <= initialTracks.length) {
    return playlist
  }

  let orderedTracks: Song[] = []
  try {
    orderedTracks = await resolveSongList(allTrackIds, initialTracks)
  } catch {
    orderedTracks = []
  }
  return {
    ...playlist,
    tracks: orderedTracks.length > 0 ? orderedTracks : initialTracks,
  }
}

export async function getToplists(): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; list?: PlaylistSummary[] }>('/weapi/toplist', {})
  return data.list ?? []
}

export async function getTopArtists(limit = 30, offset = 0): Promise<Artist[]> {
  const data = await weapiPost<{ code: number; artists?: Artist[] }>('/weapi/artist/top', {
    offset,
    limit,
    total: true,
  })
  return data.artists ?? []
}

export async function getArtistDetail(
  id: number,
): Promise<{ artist: Artist | null; hotSongs: Song[] }> {
  const data = await weapiPost<{ code: number; artist?: Artist; hotSongs?: Song[] }>(
    `/weapi/v1/artist/${id}`,
    {},
  )
  return { artist: data.artist ?? null, hotSongs: data.hotSongs ?? [] }
}

export async function getArtistAlbums(id: number, limit = 20, offset = 0): Promise<Album[]> {
  const data = await weapiPost<{ code: number; hotAlbums?: Album[] }>(
    `/weapi/artist/albums/${id}`,
    { offset, limit, total: true },
  )
  return data.hotAlbums ?? []
}

export async function getSimilarArtists(id: number): Promise<Artist[]> {
  const data = await weapiPost<{ code: number; artists?: Artist[] }>(
    '/weapi/discovery/simiArtist',
    { artistid: id },
  )
  return data.artists ?? []
}

export async function getArtistFullProfile(id: number): Promise<ArtistExtraProfile> {
  const [headRes, followRes, introRes] = await Promise.all([
    weapiPost<{
      code: number
      data?: {
        videoCount?: number
        identify?: { imageDesc?: string }
        artist?: Artist
      }
    }>('/weapi/artist/head/info/get', { id }).catch(() => null),
    weapiPost<{
      code: number
      data?: {
        isFollow?: boolean
        follow?: boolean
        fansCnt?: number
        followDay?: string
      }
    }>('/weapi/artist/follow/count/get', { id }).catch(() => null),
    weapiPost<{
      code: number
      briefDesc?: string
      introduction?: Array<{ ti?: string; txt?: string }>
    }>('/weapi/artist/introduction', { id }).catch(() => null),
  ])

  const headArtist = headRes?.data?.artist
  const introduction = (introRes?.introduction ?? [])
    .filter((item): item is { ti: string; txt: string } => Boolean(item.ti && item.txt))
    .map((item) => ({ ti: item.ti, txt: item.txt }))

  return {
    identifyDesc: headRes?.data?.identify?.imageDesc,
    alias: headArtist?.alias ?? [],
    transNames: headArtist?.transNames ?? [],
    identities: headArtist?.identities ?? [],
    videoCount: headRes?.data?.videoCount,
    musicSize: headArtist?.musicSize,
    albumSize: headArtist?.albumSize,
    mvSize: headArtist?.mvSize,
    coverUrl: headArtist?.cover ?? headArtist?.avatar,
    fansCount: followRes?.data?.fansCnt,
    isFollowed: Boolean(
      followRes?.data?.isFollow ?? followRes?.data?.follow ?? headArtist?.followed,
    ),
    followDayText: followRes?.data?.followDay || undefined,
    briefDesc: introRes?.briefDesc ?? headArtist?.briefDesc,
    introduction,
  }
}

export async function getNewAlbums(limit = 30, offset = 0): Promise<Album[]> {
  const data = await weapiPost<{ code: number; albums?: Album[] }>('/weapi/album/new', {
    area: 'ALL',
    offset,
    limit,
    total: true,
  })
  return data.albums ?? []
}

export async function getAlbumDetail(
  id: number,
): Promise<{ album: Album | null; songs: Song[] }> {
  const data = await weapiPost<{ code: number; album?: Album; songs?: Song[] }>(
    `/weapi/v1/album/${id}`,
    {},
  )
  return { album: data.album ?? null, songs: data.songs ?? [] }
}

export async function getAlbumDynamic(
  id: number,
): Promise<{ isSub: boolean; subCount?: number }> {
  const data = await weapiPost<{ code: number; isSub?: boolean; subCount?: number }>(
    '/weapi/album/detail/dynamic',
    { id },
  )
  return { isSub: Boolean(data.isSub), subCount: data.subCount }
}

export async function getNewSongs(areaId = 0): Promise<Song[]> {
  const data = await weapiPost<{ code: number; data?: Song[] }>(
    '/weapi/v1/discovery/new/songs',
    { areaId, total: true },
  )
  return data.data ?? []
}

export async function getPersonalFm(
  modeId: PersonalFmModeId = 'DEFAULT',
  limit = 3,
): Promise<Song[]> {
  const modeOpt = FM_MODES.find((item) => item.id === modeId) ?? FM_MODES[0]
  const payload: Record<string, unknown> = { imageFm: 1, limit }
  if (modeOpt.mode) {
    payload.mode = modeOpt.mode
    if (modeOpt.subMode) payload.subMode = modeOpt.subMode
  }
  const headers = { os: 'android', appver: '9.2.70', osver: '14' }
  if (window.electronAPI?.neteaseEapiPost) {
    for (const host of ['interface3.music.163.com', 'interface.music.163.com']) {
      try {
        const res = (await window.electronAPI.neteaseEapiPost(
          host,
          '/eapi/v1/radio/get',
          payload,
          headers,
        )) as { code?: number; data?: Song[] }
        if (Array.isArray(res?.data)) return res.data
      } catch {
      }
    }
  }
  const data = await weapiPost<{ code: number; data?: Song[] }>('/weapi/v1/radio/get', payload)
  return data.data ?? []
}

const chorusCache = new Map<number, SongChorusRange | null>()
const chorusInFlight = new Map<number, Promise<SongChorusRange | null>>()

export async function getSongChorus(id: number): Promise<SongChorusRange | null> {
  if (!id || id <= 0) return null
  if (chorusCache.has(id)) return chorusCache.get(id) ?? null
  const pending = chorusInFlight.get(id)
  if (pending) return pending

  const task = (async () => {
    const payload = { ids: JSON.stringify([id]) }
    type ChorusRawResp = {
      code?: number
      chorus?: Array<{ startTime?: number; endTime?: number }>
      data?: Array<{ startTime?: number; endTime?: number }>
    }
    let res: ChorusRawResp | null = null
    if (window.electronAPI?.neteaseEapiPost) {
      res = (await window.electronAPI
        .neteaseEapiPost('interface3.music.163.com', '/eapi/song/chorus', payload, {
          os: 'android',
          appver: '9.2.70',
          osver: '14',
        })
        .catch(() => null)) as ChorusRawResp | null
    }
    if (!res) {
      res = await weapiPost<ChorusRawResp>('/weapi/song/chorus', payload).catch(() => null)
    }
    const item = res?.chorus?.[0] ?? res?.data?.[0]
    const startSec = typeof item?.startTime === 'number' ? item.startTime / 1000 : -1
    const endSec = typeof item?.endTime === 'number' ? item.endTime / 1000 : -1
    const parsed =
      Number.isFinite(startSec) && Number.isFinite(endSec) && startSec >= 0 && endSec > startSec
        ? { songId: id, startSec, endSec }
        : null
    if (res) chorusCache.set(id, parsed)
    return parsed
  })().finally(() => {
    if (chorusInFlight.get(id) === task) chorusInFlight.delete(id)
  })

  chorusInFlight.set(id, task)
  return task
}

export const DESKTOP_DOWNLOAD_URL = 'https://github.com/Bocchlchan/netease-player/releases/latest'

export function isSearchRiskControlCode(code?: number): boolean {
  return code === -462 || code === 50000005
}

export function formatSearchErrorMessage(
  code: number,
  rawMessage?: string,
  isWeb = typeof window !== 'undefined' && !window.electronAPI,
): string | undefined {
  if (code === 200) return undefined
  if (code === -462) {
    return isWeb
      ? '当前网页版服务器出口触发网易云安全验证/风控（-462），完整搜索暂不可用。建议下载桌面端使用（本机网络直连，无此风控），或在搜索框尝试点选下拉联想。'
      : '当前网络环境触发网易云安全验证（-462），搜索暂不可用，请稍后重试或切换网络。'
  }
  if (code === 50000005) {
    return isWeb
      ? '当前网页版服务器出口触发网易云风控限流（50000005），完整搜索暂不可用。建议下载桌面端使用（本机网络直连，无此风控），或稍后重试。'
      : '当前搜索请求触发网易云频率限制（50000005），请稍后重试。'
  }
  const msg = rawMessage?.trim()
  if (msg) return `${msg}（错误码 ${code}）`
  return `搜索请求受限或失败（错误码 ${code}），请稍后重试。`
}

export async function searchMulti(
  keywords: string,
  type: 1 | 10 | 100 | 1000 | 1002 | 1004 | 1006 | 1009 = 1,
  limit = 30,
  offset = 0,
): Promise<{
  songs: Song[]
  lyricSongs: LyricSearchSong[]
  albums: Album[]
  artists: Artist[]
  playlists: PlaylistSummary[]
  mvs: MvItem[]
  djRadios: DjRadio[]
  users: UserProfile[]
  errorCode?: number
  errorMessage?: string
}> {
  const data = await weapiPost<{
    code: number
    message?: string
    msg?: string
    result?: {
      songs?: LyricSearchSong[]
      albums?: Album[]
      artists?: Artist[]
      playlists?: PlaylistSummary[]
      mvs?: MvItem[]
      djRadios?: DjRadio[]
      userprofiles?: UserProfile[]
    }
  }>('/weapi/cloudsearch/get/web', {
    s: keywords,
    type,
    limit,
    offset,
    total: true,
  })
  const songs = type === 1 ? (data.result?.songs ?? []) : []
  const lyricSongs = type === 1006 ? (data.result?.songs ?? []) : []
  const albums = data.result?.albums ?? []
  const artists = data.result?.artists ?? []
  const playlists = data.result?.playlists ?? []
  const mvs = data.result?.mvs ?? []
  const djRadios = data.result?.djRadios ?? []
  const users = data.result?.userprofiles ?? []
  const hasAny =
    songs.length > 0 ||
    lyricSongs.length > 0 ||
    albums.length > 0 ||
    artists.length > 0 ||
    playlists.length > 0 ||
    mvs.length > 0 ||
    djRadios.length > 0 ||
    users.length > 0
  const errorMessage =
    !hasAny && typeof data.code === 'number'
      ? formatSearchErrorMessage(data.code, data.message ?? data.msg)
      : undefined
  return {
    songs,
    lyricSongs,
    albums,
    artists,
    playlists,
    mvs,
    djRadios,
    users,
    ...(errorMessage ? { errorCode: data.code, errorMessage } : {}),
  }
}

export async function getSearchHotDetail(): Promise<HotSearchItem[]> {
  const data = await weapiPost<{ code: number; data?: HotSearchItem[] }>(
    '/weapi/hotsearchlist/get',
    {},
  )
  return data.data ?? []
}

export async function getSearchSuggest(keywords: string): Promise<SearchSuggestResult> {
  const q = keywords.trim()
  if (!q) return { songs: [], artists: [], albums: [], playlists: [] }
  const data = await weapiPost<{
    code?: number
    message?: string
    msg?: string
    result?: {
      songs?: Song[]
      artists?: Artist[]
      albums?: Album[]
      playlists?: PlaylistSummary[]
    }
  }>('/weapi/search/suggest/web', { s: q })
  const songs = data.result?.songs ?? []
  const artists = data.result?.artists ?? []
  const albums = data.result?.albums ?? []
  const playlists = data.result?.playlists ?? []
  const hasAny =
    songs.length > 0 || artists.length > 0 || albums.length > 0 || playlists.length > 0
  const errorMessage =
    !hasAny && typeof data.code === 'number' && data.code !== 200
      ? formatSearchErrorMessage(data.code, data.message ?? data.msg)
      : undefined
  return {
    songs,
    artists,
    albums,
    playlists,
    ...(errorMessage ? { errorCode: data.code, errorMessage } : {}),
  }
}

export async function getTopPlaylistsByCat(
  cat = '全部',
  limit = 30,
  offset = 0,
): Promise<PlaylistSummary[]> {
  const data = await weapiPost<{ code: number; playlists?: PlaylistSummary[] }>(
    '/weapi/playlist/list',
    {
      cat,
      order: 'hot',
      limit,
      offset,
      total: true,
    },
  )
  return data.playlists ?? []
}

export async function getArtistsByFilter(
  area: number,
  type: number,
  limit = 35,
  offset = 0,
): Promise<Artist[]> {
  const data = await weapiPost<{ code: number; artists?: Artist[] }>('/weapi/v1/artist/list', {
    area,
    type,
    initial: -1,
    limit,
    offset,
    total: true,
  })
  return data.artists ?? []
}

export async function getTopMvs(limit = 24, offset = 0): Promise<MvItem[]> {
  const data = await weapiPost<{ code: number; data?: MvItem[] }>('/weapi/mv/toplist', {
    limit,
    offset,
    total: true,
  })
  return data.data ?? []
}

export async function getArtistMvs(artistId: number, limit = 24, offset = 0): Promise<MvItem[]> {
  const data = await weapiPost<{ code: number; mvs?: MvItem[] }>('/weapi/artist/mvs', {
    artistId,
    limit,
    offset,
    total: true,
  })
  return data.mvs ?? []
}

export async function getMvDetail(mvid: number): Promise<MvItem | null> {
  const data = await weapiPost<{ code: number; data?: MvItem }>('/weapi/v1/mv/detail', {
    id: mvid,
  })
  return data.data ?? null
}

export async function getMvSource(id: number, r = 1080) {
  const { data } = await weapiPost<{ code: number; data?: { url?: string; r?: number } }>(
    '/weapi/song/enhance/play/mv/url',
    { id, r },
  )
  if (!data?.url) return null
  const resolution = Number(data.r)
  return { url: data.url, br: Number.isInteger(resolution) && resolution > 0 ? resolution : r }
}

export async function getSimilarMvs(mvid: number): Promise<MvItem[]> {
  const data = await weapiPost<{ code: number; mvs?: MvItem[] }>('/weapi/discovery/simiMV', {
    mvid,
  })
  return data.mvs ?? []
}

export async function getHotDjRadios(limit = 20, offset = 0): Promise<DjRadio[]> {
  const data = await weapiPost<{ code: number; djRadios?: DjRadio[] }>(
    '/weapi/djradio/hot/v1',
    { offset, limit },
  )
  return data.djRadios ?? []
}

export async function getDjPrograms(
  radioId: number,
  limit = 100,
  offset = 0,
): Promise<Song[]> {
  const data = await weapiPost<{ code: number; programs?: DjProgramRaw[] }>(
    '/weapi/dj/program/byradio',
    { asc: false, radioId, offset, limit },
  )
  return (data.programs ?? [])
    .map((p): Song | null => {
      const trackId = p.mainSong?.id ?? p.mainTrackId
      if (!trackId) return null
      return {
        id: trackId,
        name: p.name,
        artists: [{ id: 0, name: p.dj?.nickname ?? p.radio?.name ?? '播客主播' }],
        album: {
          id: 0,
          name: p.radio?.name ?? '播客节目',
          picUrl: p.coverUrl ?? p.radio?.picUrl,
        },
        duration: p.duration ?? 0,
      }
    })
    .filter((s): s is Song => s !== null)
}

function parseFeatureSpan(raw: unknown): FeatureSpan | undefined {
  const rec = asRecord(raw)
  if (!rec) return undefined
  const start = Number(rec.start ?? rec.startTime)
  const end = Number(rec.end ?? rec.endTime)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined
  return { start, end }
}

const featureCache = new Map<number, SongAudioFeature | null>()

export async function getSongFeatures(ids: number[]): Promise<SongAudioFeature[]> {
  const clean = ids.filter((id) => Number.isFinite(id) && id > 0)
  if (clean.length === 0) return []
  const missing = clean.filter((id) => !featureCache.has(id))
  if (missing.length > 0) {
    try {
      const res = await clientApiPost<{ code?: number; data?: unknown[] }>(
        '/api/song/feature/detail',
        { c: JSON.stringify(missing.map((id) => ({ id }))) },
      )
      for (const id of missing) featureCache.set(id, null)
      if (res?.code === 200 && Array.isArray(res.data)) {
        for (const item of res.data) {
          const rec = asRecord(item)
          const songId = Number(rec?.songId ?? rec?.id ?? 0)
          if (!songId) continue
          const feat: SongAudioFeature = {
            songId,
            bpm: Number(rec?.bpm ?? 0) || 0,
            repBpm: Number(rec?.repBpm ?? 0) || undefined,
            mode: typeof rec?.mode === 'string' ? rec.mode : undefined,
            genre: typeof rec?.genre === 'string' ? rec.genre : undefined,
            genreId: Number(rec?.genreId ?? 0) || undefined,
            lengthMs: Number(rec?.length ?? rec?.duration ?? 0) || 0,
            vocalTime: parseFeatureSpan(rec?.vocalTime),
            drumTime: parseFeatureSpan(rec?.drumTime),
            musicTime: parseFeatureSpan(rec?.musicTime),
            silenceTime: parseFeatureSpan(rec?.silenceTime),
          }
          featureCache.set(songId, feat)
        }
      }
    } catch {
    }
  }
  return clean
    .map((id) => featureCache.get(id))
    .filter((item): item is SongAudioFeature => Boolean(item))
}

export async function getSearchBestMatch(keywords: string): Promise<SearchBestMatchResult> {
  const q = keywords.trim()
  const empty: SearchBestMatchResult = { artists: [], albums: [], playlists: [], songs: [] }
  if (!q) return empty
  try {
    const res = await clientApiPost<{
      code?: number
      data?: { resDTOList?: unknown[] }
    }>('/api/search/bestmatch/get', { keyword: q, scene: 'normal' })
    const list = res?.data?.resDTOList
    if (res?.code !== 200 || !Array.isArray(list)) return empty
    const out: SearchBestMatchResult = { artists: [], albums: [], playlists: [], songs: [] }
    for (const rawEntry of list) {
      const entry = asRecord(rawEntry)
      if (!entry) continue
      const dto = asRecord(entry.resourceDTO) ?? entry
      const rtype = String(dto.resourceType ?? dto.type ?? entry.resourceType ?? '').toLowerCase()
      const base = asRecord(dto.baseInfo) ?? dto
      const dtoId = Number(dto.resourceId ?? 0)
      const uiImage = String(
        asRecord(asRecord(dto.uiElement)?.image)?.imageUrl ?? '',
      )
      if (rtype === 'artist') {
        const src = asRecord(base.artistDTO) ?? base
        const id = Number(src.id ?? dtoId)
        if (id > 0) {
          out.artists.push({
            id,
            name: String(src.name ?? ''),
            picUrl: String(src.picUrl ?? src.img1v1Url ?? uiImage),
            albumSize: Number(src.albumSize ?? 0) || undefined,
            musicSize: Number(src.musicSize ?? 0) || undefined,
          })
        }
      } else if (rtype === 'album') {
        const src = asRecord(base.albumDTO) ?? base
        const id = Number(src.id ?? dtoId)
        if (id > 0) {
          const ar = asRecord(src.artist)
          out.albums.push({
            id,
            name: String(src.name ?? ''),
            picUrl: String(src.picUrl ?? uiImage),
            size: Number(src.size ?? 0) || undefined,
            publishTime: Number(src.publishTime ?? 0) || undefined,
            artist: ar ? { id: Number(ar.id ?? 0), name: String(ar.name ?? '') } : undefined,
          })
        }
      } else if (rtype === 'playlist') {
        const src = asRecord(base.playlistDTO) ?? base
        const id = Number(src.id ?? dtoId)
        if (id > 0) {
          out.playlists.push({
            id,
            name: String(src.name ?? ''),
            coverImgUrl: String(src.coverImgUrl ?? uiImage),
            trackCount: Number(src.trackCount ?? 0) || undefined,
            playCount: Number(src.playCount ?? 0) || undefined,
          })
        }
      } else if (rtype === 'song') {
        const src = asRecord(base.songDTO) ?? base
        const id = Number(src.id ?? dtoId)
        if (id > 0 && typeof src.name === 'string') {
          out.songs.push(src as unknown as Song)
        }
      }
    }
    return out
  } catch {
    return empty
  }
}

export async function recognizeAudioFingerprint(
  encodedFp: string,
  durationSec: number,
  sessionId?: string,
  times = 1,
): Promise<AudioMatchItem[]> {
  const sid = sessionId || Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  const res = await clientApiPost<{
    code?: number
    message?: string
    data?: { result?: Array<{ song?: Song; startTime?: number }> }
  }>('/api/music/audio/match', {
    sessionId: sid,
    algorithmCode: 'shazam_v2',
    duration: Math.max(1, Math.round(durationSec)),
    rawdata: encodedFp,
    times,
    decrypt: '1',
  })
  if (res?.code !== 200) {
    throw new Error(res?.message || '听歌识曲服务暂不可用')
  }
  return (res.data?.result ?? [])
    .filter((item): item is { song: Song; startTime?: number } => Boolean(item?.song?.id))
    .map((item) => ({
      song: item.song,
      startTimeMs: typeof item.startTime === 'number' ? item.startTime : 0,
    }))
}

const SMART_EFFECT_LINK =
  'https://d2.music.126.net/dmusic/obj/w5zCg8OAw6HDjzjDgMK_/62585077490/d304/ad18/501b/a94beb00c4a298aafb55d76cce1f491b.data?download=effect_master_ncae_20250915'
const SMART_EFFECT_MD5 = 'a94beb00c4a298aafb55d76cce1f491b'

export async function getOfficialSoundEffects(): Promise<OfficialSoundEffectItem[]> {
  const out: OfficialSoundEffectItem[] = []
  const seen = new Set<number>()
  for (const exposeType of [5, 6, 7]) {
    try {
      const res = await clientApiPost<{ code?: number; data?: unknown[] }>(
        '/api/usertool/sound/queryAllSound',
        { exposeType },
      )
      if (res?.code !== 200 || !Array.isArray(res.data)) continue
      for (const raw of res.data) {
        const item = asRecord(raw)
        const id = Number(item?.id ?? 0)
        const name = String(item?.name ?? '').trim()
        if (!id || !name || seen.has(id)) continue
        seen.add(id)
        const materials = Array.isArray(item?.soundMaterialList) ? item.soundMaterialList : []
        const mat = asRecord(materials[0])
        const permit = asRecord(item?.vipAuthRespItem)
        let link = String(mat?.link ?? '')
        let md5 = String(mat?.md5 ?? '')
        if (id === 200 && !link) {
          link = SMART_EFFECT_LINK
          md5 = SMART_EFFECT_MD5
        }
        out.push({
          id,
          name,
          description: String(item?.subTitle ?? ''),
          brief: String(item?.exposeDescText ?? item?.subTitle ?? ''),
          link,
          md5,
          featured: exposeType !== 7,
          vipType: Number(permit?.vipType ?? 0),
          canUse: permit?.canUse !== false,
        })
      }
    } catch {
    }
  }
  return out
}

export async function getSmartSoundKey(songId: number): Promise<string> {
  if (!songId || songId <= 0) return ''
  try {
    const res = await clientApiPost<{ code?: number; data?: { soundKey?: string } }>(
      '/api/usertool/smart/sound/get',
      { songId },
    )
    return res?.code === 200 ? String(res.data?.soundKey ?? '') : ''
  } catch {
    return ''
  }
}

export async function getMasterSoundEffect(songId: number): Promise<OfficialSoundEffectItem | null> {
  if (!songId || songId <= 0) return null
  try {
    const res = await clientApiPost<{ code?: number; data?: unknown[] }>(
      '/api/vip-rights/svip/sound/effect/get',
      { songIds: [songId] },
    )
    const item = asRecord(res?.data?.[0])
    const eff = asRecord(item?.effect)
    const link = String(eff?.url ?? '')
    if (!item || !link) return null
    return {
      id: songId,
      name: String(item.baseName ?? 'AI 调音大师'),
      brief: String(item.shortText ?? ''),
      description: String(item.longText ?? ''),
      link,
      md5: String(eff?.md5 ?? ''),
      featured: true,
      vipType: 1,
      canUse: true,
    }
  } catch {
    return null
  }
}

export async function getEmotionFeatures(songId: number): Promise<Record<string, unknown> | null> {
  if (!songId || songId <= 0) return null
  try {
    const res = await clientApiPost<{ code?: number; data?: unknown[] }>(
      '/api/vip-rights/emotion/audio/effect/get',
      { songIds: [songId] },
    )
    return res?.code === 200 ? asRecord(res.data?.[0]) : null
  } catch {
    return null
  }
}
