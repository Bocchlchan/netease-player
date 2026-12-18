import { weapiPost } from './client'
import { getPlayRecordItems } from './library'
import { getSongArtistList, type PlayRecordRankItem, type Song, type UserDetailInfo } from './types'
import { getUserDetail } from './user'

export type ReportPeriod = 'week' | 'month' | 'year'

export interface ReportSongEntry {
  song: Song
  playCount: number
  score?: number
  durationMinutes?: number
}

export interface ReportArtistSummary {
  id: number
  name: string
  picUrl?: string
  playCount: number
  trackCount: number
  fromOfficialReport: boolean
}

export interface ReportTimelineCard {
  key: string
  title: string
  subtitle?: string
  durationMinutes?: number
  playCount?: number
  topSong?: Song
  topSongName?: string
  timestamp?: number
}

export interface ReportHighlightCard {
  label: string
  value: string
  detail?: string
}

export interface ListeningReportBundle {
  period: ReportPeriod
  annualYear: number
  totalListenSongs: number | null
  totalDurationMinutes: number | null
  periodDurationMinutes: number | null
  periodPlayCount: number | null
  todayPlayCount: number | null
  todaySongs: ReportSongEntry[]
  weekTopSongs: PlayRecordRankItem[]
  allTimeTopSongs: PlayRecordRankItem[]
  topArtists: ReportArtistSummary[]
  timeline: ReportTimelineCard[]
  highlights: ReportHighlightCard[]
  annualHighlights: ReportHighlightCard[]
  annualAvailableYears: number[]
  needLogin: boolean
}

const MOBILE_EAPI_HEADERS = {
  os: 'android',
  appver: '9.2.70',
  osver: '14',
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
}

function readNum(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() && Number.isFinite(Number(val))) return Number(val)
  return null
}

function readStr(val: unknown): string | null {
  if (typeof val !== 'string') return null
  const trimmed = val.trim()
  return trimmed || null
}

export function secondsOrMsToMinutes(raw: unknown): number | null {
  const n = readNum(raw)
  if (n === null || n <= 0) return null
  if (n >= 100_000_000) return Math.max(1, Math.round(n / 60_000))
  return Math.max(1, Math.round(n / 60))
}

function computePeriodEndTime(period: ReportPeriod, nowMs = Date.now()): number {
  const d = new Date(nowMs)
  if (period === 'week') {
    const day = d.getDay()
    const daysUntilSat = (6 - day + 7) % 7
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysUntilSat)
    return target.getTime()
  }
  if (period === 'month') {
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    return lastDay.getTime()
  }
  return new Date(d.getFullYear(), 11, 31).getTime()
}

function normalizeReportSong(raw: unknown): Song | null {
  const rec = asRecord(raw)
  if (!rec) return null
  const nestedSong = asRecord(rec.song) ?? asRecord(rec.songInfo) ?? rec
  const id = readNum(nestedSong.id ?? nestedSong.songId ?? rec.songId)
  const name = readStr(nestedSong.name ?? nestedSong.songName ?? rec.songName)
  if (!id || !name) return null

  const arRaw = Array.isArray(nestedSong.ar)
    ? nestedSong.ar
    : Array.isArray(nestedSong.artists)
      ? nestedSong.artists
      : null
  const artistName = readStr(rec.artistName ?? nestedSong.artistName)
  const artists = arRaw
    ? (arRaw as Song['ar'])
    : artistName
      ? [{ id: readNum(rec.artistId) ?? 0, name: artistName }]
      : undefined
  const al = asRecord(nestedSong.al) ?? asRecord(nestedSong.album)
  const picUrl = readStr(
    al?.picUrl ?? nestedSong.picUrl ?? rec.albumCoverUrl ?? rec.coverUrl ?? rec.picUrl,
  )

  return {
    id,
    name,
    ar: artists,
    al: al
      ? {
          id: readNum(al.id) ?? 0,
          name: readStr(al.name) ?? '',
          picUrl: picUrl ?? undefined,
        }
      : picUrl
        ? { id: 0, name: readStr(rec.albumName) ?? '', picUrl }
        : undefined,
    dt: readNum(nestedSong.dt ?? nestedSong.duration) ?? undefined,
    mv: readNum(nestedSong.mv ?? nestedSong.mvid) ?? undefined,
  }
}

function formatTsDate(ts: number): string {
  const ms = ts < 1e11 ? ts * 1000 : ts
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}

function extractPeakHourLabel(rawData: Record<string, unknown> | null): string | null {
  if (!rawData) return null
  const timeDist = asRecord(rawData.timeDistribution)
  const peakHour = readNum(rawData.peakHour ?? timeDist?.peakHour ?? rawData.maxHour)
  if (peakHour === null || peakHour < 0 || peakHour > 23) return null
  return `${String(peakHour).padStart(2, '0')}:00 档`
}

export function parseListeningReportBundle(input: {
  period: ReportPeriod
  annualYear: number
  userDetail?: UserDetailInfo | null
  totalRes?: unknown
  todayRes?: unknown
  realtimeRes?: unknown
  reportRes?: unknown
  yearRes?: unknown
  weekflowRes?: unknown
  annualRes?: unknown
  weekTopSongs?: PlayRecordRankItem[]
  allTimeTopSongs?: PlayRecordRankItem[]
}): ListeningReportBundle {
  const {
    period,
    annualYear,
    userDetail,
    totalRes,
    todayRes,
    realtimeRes,
    reportRes,
    yearRes,
    weekflowRes,
    annualRes,
    weekTopSongs = [],
    allTimeTopSongs = [],
  } = input

  const totalRoot = asRecord(totalRes)
  const todayRoot = asRecord(todayRes)
  const realtimeRoot = asRecord(realtimeRes)
  const reportRoot = asRecord(reportRes)
  const yearRoot = asRecord(yearRes)
  const weekflowRoot = asRecord(weekflowRes)
  const annualRoot = asRecord(annualRes)

  const totalData = asRecord(totalRoot?.data)
  const todayData = asRecord(todayRoot?.data)
  const realtimeData = asRecord(realtimeRoot?.data)
  const reportData = asRecord(reportRoot?.data)
  const yearData = asRecord(yearRoot?.data)
  const weekflowData = asRecord(weekflowRoot?.data)
  const annualData = asRecord(annualRoot?.data)

  const totalDurationMinutes =
    secondsOrMsToMinutes(
      totalData?.totalDuration ??
        totalData?.duration ??
        totalData?.listenDuration ??
        totalData?.totalTime ??
        weekflowData?.totalTime,
    ) ?? null

  const realtimeOrReport = reportData ?? realtimeData
  const periodDurationMinutes =
    secondsOrMsToMinutes(
      realtimeData?.listenDuration ??
        realtimeData?.duration ??
        reportData?.listenDuration ??
        reportData?.totalDuration ??
        asRecord(reportData?.summary)?.totalListenDuration ??
        weekflowData?.totalTime,
    ) ?? null

  const periodPlayCount =
    readNum(
      realtimeOrReport?.songCount ??
        realtimeOrReport?.playCount ??
        realtimeOrReport?.totalPlayCount ??
        asRecord(reportData?.summary)?.totalListenCount,
    ) ?? null

  const rawTodayList =
    (Array.isArray(todayData?.playRankList) && todayData.playRankList) ||
    (Array.isArray(todayData?.list) && todayData.list) ||
    (Array.isArray(todayData?.songs) && todayData.songs) ||
    (Array.isArray(todayRoot?.data) && todayRoot.data) ||
    []

  const todaySongs: ReportSongEntry[] = []
  for (const item of rawTodayList) {
    const rec = asRecord(item)
    const song = normalizeReportSong(rec)
    if (!song) continue
    todaySongs.push({
      song,
      playCount: readNum(rec?.playCount ?? rec?.count) ?? 1,
      durationMinutes: secondsOrMsToMinutes(rec?.playDuration ?? rec?.listenDuration) ?? undefined,
    })
  }

  const todayPlayCount =
    readNum(todayData?.todaySongPlayCount ?? todayData?.totalCount) ??
    (todaySongs.length > 0 ? todaySongs.reduce((sum, s) => sum + s.playCount, 0) : null)

  const officialArtistsRaw =
    (Array.isArray(reportData?.topArtists) && reportData.topArtists) ||
    (Array.isArray(yearData?.topArtists) && yearData.topArtists) ||
    (Array.isArray(annualData?.topArtists) && annualData.topArtists) ||
    []

  let topArtists: ReportArtistSummary[] = []
  for (const raw of officialArtistsRaw) {
    const rec = asRecord(raw)
    const name = readStr(rec?.artistName ?? rec?.name)
    if (!name) continue
    topArtists.push({
      id: readNum(rec?.artistId ?? rec?.id) ?? 0,
      name,
      picUrl: readStr(rec?.picUrl ?? rec?.coverUrl) ?? undefined,
      playCount: readNum(rec?.listenCount ?? rec?.playCount) ?? 1,
      trackCount: readNum(rec?.songCount ?? rec?.trackCount) ?? 1,
      fromOfficialReport: true,
    })
  }

  if (topArtists.length === 0) {
    const sourceItems =
      period === 'week'
        ? weekTopSongs.length > 0
          ? weekTopSongs
          : allTimeTopSongs
        : allTimeTopSongs.length > 0
          ? allTimeTopSongs
          : weekTopSongs
    const byArtist = new Map<string, ReportArtistSummary>()
    for (const item of sourceItems) {
      const weight = item.playCount > 0 ? item.playCount : Math.max(1, item.score || 1)
      const cover = item.song.al?.picUrl ?? item.song.album?.picUrl
      for (const artist of getSongArtistList(item.song)) {
        if (!artist.name) continue
        const key = artist.id > 0 ? String(artist.id) : artist.name
        const prev = byArtist.get(key)
        if (prev) {
          prev.playCount += weight
          prev.trackCount += 1
          if (!prev.picUrl && cover) prev.picUrl = cover
        } else {
          byArtist.set(key, {
            id: artist.id,
            name: artist.name,
            picUrl: cover,
            playCount: weight,
            trackCount: 1,
            fromOfficialReport: false,
          })
        }
      }
    }
    topArtists = Array.from(byArtist.values())
      .sort((a, b) => b.playCount - a.playCount || b.trackCount - a.trackCount)
      .slice(0, 8)
  }

  const timeline: ReportTimelineCard[] = []
  const rawTimeline =
    (Array.isArray(weekflowData?.detail) && weekflowData.detail) ||
    (Array.isArray(weekflowData?.records) && weekflowData.records) ||
    (Array.isArray(weekflowData?.weekData) && weekflowData.weekData) ||
    []
  for (let i = 0; i < rawTimeline.length; i++) {
    const rec = asRecord(rawTimeline[i])
    if (!rec) continue
    const inner = asRecord(rec.data) ?? rec
    const topSongRaw = asRecord(inner.topSong) ?? asRecord(rec.song)
    const topSong = normalizeReportSong(topSongRaw ?? rec) ?? undefined
    const timestamp = readNum(rec.recordTime ?? rec.timestamp ?? inner.recordTime) ?? undefined
    const title =
      readStr(inner.weekRange ?? rec.title ?? inner.day) ??
      (timestamp ? formatTsDate(timestamp) : null) ??
      `记录 #${i + 1}`
    const subtitle = readStr(rec.summary ?? inner.summary) ?? undefined
    const topSongName =
      topSong?.name ?? readStr(topSongRaw?.songName ?? topSongRaw?.name ?? rec.songName) ?? undefined
    timeline.push({
      key: readStr(rec.rowKey ?? rec.recordId) ?? `${title}-${i}`,
      title,
      subtitle,
      durationMinutes: secondsOrMsToMinutes(inner.listenDuration ?? rec.duration ?? inner.duration) ?? undefined,
      playCount: readNum(topSongRaw?.playCount ?? inner.playCount ?? rec.playCount) ?? undefined,
      topSong,
      topSongName,
      timestamp,
    })
  }

  const highlights: ReportHighlightCard[] = []
  const mostPlay = asRecord(weekflowData?.mostPlay)
  const mostPlaySong = normalizeReportSong(mostPlay)
  const mostPlayCount = readNum(mostPlay?.playCount)
  if (mostPlaySong) {
    highlights.push({
      label: '时光机循环最多',
      value: mostPlaySong.name,
      detail: mostPlayCount ? `播放 ${mostPlayCount} 次` : undefined,
    })
  }
  const peakHour = extractPeakHourLabel(reportData ?? yearData)
  if (peakHour) {
    highlights.push({
      label: '最常听歌时段',
      value: peakHour,
      detail: '你的黄金沉浸时间',
    })
  }
  const totalCountVal = readNum(totalData?.totalCount ?? totalData?.playCount)
  if (totalCountVal && totalCountVal > 0) {
    highlights.push({
      label: '历史累计播放次数',
      value: `${totalCountVal.toLocaleString('zh-CN')} 次`,
    })
  }

  const annualHighlights: ReportHighlightCard[] = []
  const annualSummary = asRecord(annualData?.summary) ?? annualData
  const annualTopSong = normalizeReportSong(
    annualSummary?.mostListenSong ??
      annualSummary?.firstListenSong ??
      (Array.isArray(annualData?.topSongs) ? annualData.topSongs[0] : null),
  )
  const annualTopArtist = asRecord(annualSummary?.favoriteArtist ?? annualSummary?.mostListenArtist)
  const annualListenMinutes = secondsOrMsToMinutes(
    annualSummary?.totalListenDuration ??
      annualSummary?.listenDuration ??
      annualData?.listenTime ??
      yearData?.listenDuration,
  )
  const annualListenCount = readNum(
    annualSummary?.totalListenCount ?? annualData?.songCount ?? yearData?.songCount,
  )
  const annualTags =
    readStr(annualData?.mostTags ?? annualData?.keyword ?? yearData?.keyword) ?? null

  if (annualListenMinutes !== null) {
    annualHighlights.push({
      label: `${annualYear} 年听歌时长`,
      value:
        annualListenMinutes >= 60
          ? `${Math.floor(annualListenMinutes / 60)} 小时 ${annualListenMinutes % 60} 分钟`
          : `${annualListenMinutes} 分钟`,
      detail: annualListenCount ? `累计收听 ${annualListenCount} 首` : undefined,
    })
  } else if (annualListenCount !== null) {
    annualHighlights.push({
      label: `${annualYear} 年听歌总量`,
      value: `${annualListenCount} 首`,
    })
  }
  if (annualTopSong) {
    annualHighlights.push({
      label: `${annualYear} 年度代表曲目`,
      value: annualTopSong.name,
      detail: getSongArtistList(annualTopSong).map((a) => a.name).join(' / ') || undefined,
    })
  }
  if (readStr(annualTopArtist?.artistName ?? annualTopArtist?.name)) {
    const artistCount = readNum(annualTopArtist?.playCount ?? annualTopArtist?.listenCount)
    annualHighlights.push({
      label: `${annualYear} 最常陪伴歌手`,
      value: readStr(annualTopArtist?.artistName ?? annualTopArtist?.name)!,
      detail: artistCount ? `播放 ${artistCount} 次` : undefined,
    })
  }
  if (annualTags) {
    annualHighlights.push({
      label: `${annualYear} 音乐关键词`,
      value: annualTags,
    })
  }

  const hasAnyData = Boolean(
    userDetail?.listenSongs !== undefined ||
      totalDurationMinutes !== null ||
      periodDurationMinutes !== null ||
      todaySongs.length > 0 ||
      weekTopSongs.length > 0 ||
      allTimeTopSongs.length > 0 ||
      timeline.length > 0 ||
      annualHighlights.length > 0,
  )

  const codes = [totalRoot, todayRoot, realtimeRoot, reportRoot, yearRoot, weekflowRoot, annualRoot]
    .map((r) => readNum(r?.code))
    .filter((c): c is number => c !== null)

  return {
    period,
    annualYear,
    totalListenSongs: userDetail?.listenSongs ?? readNum(totalData?.songCount) ?? null,
    totalDurationMinutes,
    periodDurationMinutes,
    periodPlayCount,
    todayPlayCount,
    todaySongs,
    weekTopSongs,
    allTimeTopSongs,
    topArtists,
    timeline,
    highlights,
    annualHighlights,
    annualAvailableYears: [2024, 2023, 2022, 2021],
    needLogin: !hasAnyData && codes.includes(301),
  }
}

async function callReportEndpoint(
  apiPath: string,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  if (window.electronAPI?.neteaseEapiPost) {
    for (const host of ['interface3.music.163.com', 'interface.music.163.com']) {
      try {
        return await window.electronAPI.neteaseEapiPost(host, apiPath, payload, MOBILE_EAPI_HEADERS)
      } catch {
      }
    }
  }
  return weapiPost(apiPath.replace(/^\/eapi\//, '/weapi/'), payload, MOBILE_EAPI_HEADERS)
}

export async function getListeningReport(
  uid: number,
  options?: { period?: ReportPeriod; annualYear?: number },
): Promise<ListeningReportBundle> {
  const period = options?.period ?? 'week'
  const annualYear = options?.annualYear ?? 2024
  const annualKey = annualYear <= 2019 ? 'userdata' : 'data'
  const endTime = computePeriodEndTime(period)

  const results = await Promise.allSettled([
    getUserDetail(uid),
    callReportEndpoint('/eapi/content/activity/listen/data/total'),
    callReportEndpoint('/eapi/content/activity/listen/data/today/song/play/rank'),
    callReportEndpoint('/eapi/content/activity/listen/data/realtime/report', {
      type: period === 'year' ? 'month' : period,
    }),
    callReportEndpoint('/eapi/content/activity/listen/data/report', {
      type: period,
      endTime: String(endTime),
    }),
    callReportEndpoint('/eapi/content/activity/listen/data/year/report'),
    weapiPost('/weapi/vipmusic/newrecord/weekflow', period === 'year' ? {
      startTime: new Date(annualYear, 0, 1).getTime(),
      endTime: new Date(annualYear, 11, 31, 23, 59, 59).getTime(),
      type: 1,
      limit: 60,
    } : {}),
    callReportEndpoint(`/eapi/activity/summary/annual/${annualYear}/${annualKey}`),
    getPlayRecordItems(uid, 1),
    getPlayRecordItems(uid, 0),
  ])

  const valueAt = <T>(idx: number, fallback: T): T =>
    results[idx].status === 'fulfilled' ? (results[idx].value as T) : fallback

  return parseListeningReportBundle({
    period,
    annualYear,
    userDetail: valueAt(0, null),
    totalRes: valueAt(1, null),
    todayRes: valueAt(2, null),
    realtimeRes: valueAt(3, null),
    reportRes: valueAt(4, null),
    yearRes: valueAt(5, null),
    weekflowRes: valueAt(6, null),
    annualRes: valueAt(7, null),
    weekTopSongs: valueAt(8, [] as PlayRecordRankItem[]),
    allTimeTopSongs: valueAt(9, [] as PlayRecordRankItem[]),
  })
}
