import { asRecord, weapiPost } from './client'
import { getPlayRecordItems } from './library'
import { getSongArtistList, type PlayRecordRankItem, type Song, type UserDetailInfo } from './types'
import { getUserDetail } from './user'

export type ReportPeriod = 'week' | 'month' | 'year'

export interface DailyListenBucket {
  key: string
  label: string
  minutes: number
  isToday: boolean
  dateMs: number
}

export interface AnnualFootprintItem {
  year: number
  durationMinutes: number | null
  songCount: number | null
  title: string
  subtitle?: string
  topSong?: Song
  topArtistName?: string
  keywords?: string
}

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
  periodRangeLabel: string
  periodTotalDays: number
  listenedDays: number | null
  dailyBars: DailyListenBucket[]
  needLogin: boolean
}

const MOBILE_EAPI_HEADERS = {
  os: 'android',
  appver: '9.2.70',
  osver: '14',
}

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'] as const

export function getAvailableAnnualYears(nowMs = Date.now()): number[] {
  const currentYear = new Date(nowMs).getFullYear()
  const maxYear = Math.max(2024, currentYear)
  const years: number[] = []
  for (let y = maxYear; y >= 2021; y -= 1) {
    years.push(y)
  }
  return years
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

export function secondsOrMsToMinutes(raw: unknown, maxSeconds?: number): number | null {
  const n = readNum(raw)
  if (n === null || n <= 0) return null
  const isMs = n >= 100_000_000 || (maxSeconds !== undefined && n > maxSeconds)
  return isMs ? Math.max(1, Math.round(n / 60_000)) : Math.max(1, Math.round(n / 60))
}

export function computePeriodRange(
  period: ReportPeriod,
  offset = 0,
  nowMs = Date.now(),
): { startMs: number; endMs: number; reportEndMs: number; label: string; totalDays: number } {
  const d = new Date(nowMs)
  if (period === 'week') {
    const startOfWeek = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay() + offset * 7)
    const endMidnight = new Date(startOfWeek.getFullYear(), startOfWeek.getMonth(), startOfWeek.getDate() + 6)
    const endOfWeek = new Date(endMidnight.getFullYear(), endMidnight.getMonth(), endMidnight.getDate(), 23, 59, 59, 999)
    return {
      startMs: startOfWeek.getTime(),
      endMs: endOfWeek.getTime(),
      reportEndMs: endMidnight.getTime(),
      label: `${startOfWeek.getMonth() + 1}.${startOfWeek.getDate()} - ${endMidnight.getMonth() + 1}.${endMidnight.getDate()}`,
      totalDays: 7,
    }
  }
  if (period === 'month') {
    const first = new Date(d.getFullYear(), d.getMonth() + offset, 1)
    const lastMidnight = new Date(first.getFullYear(), first.getMonth() + 1, 0)
    const last = new Date(lastMidnight.getFullYear(), lastMidnight.getMonth(), lastMidnight.getDate(), 23, 59, 59, 999)
    return {
      startMs: first.getTime(),
      endMs: last.getTime(),
      reportEndMs: lastMidnight.getTime(),
      label: `${first.getFullYear()} 年 ${first.getMonth() + 1} 月`,
      totalDays: lastMidnight.getDate(),
    }
  }
  const year = d.getFullYear() + offset
  const lastMidnight = new Date(year, 11, 31)
  return {
    startMs: new Date(year, 0, 1).getTime(),
    endMs: new Date(year, 11, 31, 23, 59, 59, 999).getTime(),
    reportEndMs: lastMidnight.getTime(),
    label: `${year} 年`,
    totalDays: 365,
  }
}

const DURATION_KEYS = [
  'listenDuration',
  'totalListenDuration',
  'totalDuration',
  'sumDuration',
  'playDuration',
  'totalPlayDuration',
  'listenTime',
  'totalTime',
  'duration',
] as const

const SONG_LIKE_KEYS = ['songId', 'songName', 'artistName', 'ar', 'artists', 'al', 'album'] as const

function isSongLikeRecord(rec: Record<string, unknown>): boolean {
  return SONG_LIKE_KEYS.some((k) => rec[k] !== undefined)
}

function extractNestedDurationMinutes(
  root: Record<string, unknown> | null,
  maxSeconds?: number,
  depth = 0,
): number | null {
  if (!root || depth > 3 || isSongLikeRecord(root)) return null
  for (const key of DURATION_KEYS) {
    if (key in root) {
      const mins = secondsOrMsToMinutes(root[key], maxSeconds)
      if (mins !== null) return mins
    }
  }
  for (const nestedKey of ['summary', 'baseInfo', 'overview', 'listenData', 'report', 'stat', 'stats', 'data']) {
    const child = asRecord(root[nestedKey])
    if (child) {
      const found = extractNestedDurationMinutes(child, maxSeconds, depth + 1)
      if (found !== null) return found
    }
  }
  if (depth < 2) {
    for (const val of Object.values(root)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const found = extractNestedDurationMinutes(val as Record<string, unknown>, maxSeconds, depth + 1)
        if (found !== null) return found
      }
    }
  }
  return null
}

function collectCandidateDailyArrays(
  root: Record<string, unknown> | null,
  out: unknown[][] = [],
  depth = 0,
): unknown[][] {
  if (!root || depth > 3) return out
  for (const [key, val] of Object.entries(root)) {
    if (Array.isArray(val) && val.length >= 1 && val.length <= 31) {
      if (/daily|day|week|time|chart|trend|bar|list/i.test(key)) {
        out.push(val)
      }
    } else if (val && typeof val === 'object' && !Array.isArray(val) && depth < 3) {
      collectCandidateDailyArrays(val as Record<string, unknown>, out, depth + 1)
    }
  }
  return out
}

function buildDailyBars(
  period: ReportPeriod,
  range: { startMs: number; endMs: number; totalDays: number },
  rawSources: Array<Record<string, unknown> | null>,
  todayMinutesFallback: number | null,
  nowMs: number,
): { dailyBars: DailyListenBucket[]; listenedDays: number | null } {
  if (period === 'year') return { dailyBars: [], listenedDays: null }

  const todayDate = new Date(nowMs)
  const todayKey = `${todayDate.getFullYear()}-${todayDate.getMonth() + 1}-${todayDate.getDate()}`
  const minutesByKey = new Map<string, number>()

  for (const data of rawSources) {
    if (!data) continue
    const arrays: unknown[][] = []
    for (const arr of [
      data.dailyList,
      data.dayList,
      data.days,
      data.dayData,
      data.dayStats,
      data.dailyStats,
      data.dailyData,
      data.listenTimeList,
      data.durationList,
      data.chartData,
      data.timeList,
      data.weekDayList,
    ]) {
      if (Array.isArray(arr) && arr.length > 0) arrays.push(arr)
    }
    if (arrays.length === 0) collectCandidateDailyArrays(data, arrays)

    for (const arr of arrays) {
      if (!Array.isArray(arr) || arr.length === 0) continue
      for (let i = 0; i < arr.length; i += 1) {
        const item = asRecord(arr[i])
        if (!item || isSongLikeRecord(item)) continue
        const tsRaw = readNum(
          item.date ?? item.dayTime ?? item.timestamp ?? item.time ?? item.recordTime ?? item.dayTimestamp,
        )
        if (!tsRaw && (item.id !== undefined || item.name !== undefined)) continue
        const mins = secondsOrMsToMinutes(
          item.listenDuration ??
            item.duration ??
            item.listenTime ??
            item.totalDuration ??
            item.playDuration ??
            item.value,
          86_400 * 1.1,
        )
        if (mins === null) continue
        if (tsRaw && tsRaw > 1_000_000_000) {
          const dt = new Date(tsRaw < 1e11 ? tsRaw * 1000 : tsRaw)
          if (!Number.isNaN(dt.getTime())) {
            const key = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`
            minutesByKey.set(key, Math.max(minutesByKey.get(key) ?? 0, mins))
          }
        } else if (i < range.totalDays) {
          const dt = new Date(range.startMs)
          dt.setDate(dt.getDate() + i)
          const key = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`
          minutesByKey.set(key, Math.max(minutesByKey.get(key) ?? 0, mins))
        }
      }
    }
  }

  if (
    todayMinutesFallback !== null &&
    todayMinutesFallback > 0 &&
    !minutesByKey.has(todayKey) &&
    todayDate.getTime() >= range.startMs &&
    todayDate.getTime() <= range.endMs
  ) {
    minutesByKey.set(todayKey, todayMinutesFallback)
  }

  if (minutesByKey.size === 0) return { dailyBars: [], listenedDays: null }

  const dailyBars: DailyListenBucket[] = []
  let listenedDays = 0
  for (let i = 0; i < range.totalDays; i += 1) {
    const dt = new Date(range.startMs)
    dt.setDate(dt.getDate() + i)
    const key = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`
    const isToday = key === todayKey
    const minutes = minutesByKey.get(key) ?? 0
    if (minutes > 0) listenedDays += 1
    dailyBars.push({
      key,
      label:
        period === 'week'
          ? isToday
            ? '今'
            : WEEKDAY_SHORT[dt.getDay()]
          : isToday
            ? '今'
            : String(dt.getDate()),
      minutes,
      isToday,
      dateMs: dt.getTime(),
    })
  }

  return { dailyBars, listenedDays }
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
  periodOffset?: number
  nowMs?: number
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
    periodOffset = 0,
    nowMs = Date.now(),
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

  const range = computePeriodRange(period, periodOffset, nowMs)
  const periodMaxSeconds =
    period === 'week'
      ? 604_800 * 1.1
      : period === 'month'
        ? range.totalDays * 86_400 * 1.1
        : undefined
  const totalDurationMinutes =
    extractNestedDurationMinutes(totalData) ??
    secondsOrMsToMinutes(weekflowData?.totalTime) ??
    null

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
    readNum(
      todayData?.todaySongPlayCount ??
        todayData?.totalPlayCount ??
        todayData?.totalCount ??
        todayData?.playCount,
    ) ??
    (todaySongs.length > 0 ? todaySongs.reduce((sum, s) => sum + s.playCount, 0) : null)

  const todayMinutesFromApi =
    secondsOrMsToMinutes(
      todayData?.todayListenDuration ?? todayData?.listenDuration ?? todayData?.totalDuration,
      86_400 * 1.1,
    ) ??
    (() => {
      const sum = todaySongs.reduce((acc, item) => acc + (item.durationMinutes ?? 0), 0)
      return sum > 0 ? sum : null
    })()

  const { dailyBars, listenedDays: computedListenedDays } = buildDailyBars(
    period,
    range,
    [reportData, realtimeData, weekflowData],
    todayMinutesFromApi,
    nowMs,
  )
  const barsSumMinutes = dailyBars.reduce((acc, b) => acc + b.minutes, 0)

  const realtimeOrReport = reportData ?? realtimeData
  const periodDurationMinutes =
    extractNestedDurationMinutes(realtimeData, periodMaxSeconds) ??
    extractNestedDurationMinutes(reportData, periodMaxSeconds) ??
    (periodOffset === 0 ? secondsOrMsToMinutes(weekflowData?.totalTime, periodMaxSeconds) : null) ??
    (barsSumMinutes > 0 ? barsSumMinutes : null)

  const periodPlayCount =
    readNum(
      realtimeOrReport?.songCount ??
        realtimeOrReport?.playCount ??
        realtimeOrReport?.playSongCount ??
        realtimeOrReport?.totalPlayCount ??
        realtimeOrReport?.listenCount ??
        asRecord(reportData?.summary)?.totalListenCount ??
        asRecord(reportData?.summary)?.songCount,
    ) ?? null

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

  const listenedDays =
    readNum(
      reportData?.listenDays ??
        realtimeData?.listenDays ??
        reportData?.activeDays ??
        asRecord(reportData?.summary)?.listenDays,
    ) ?? computedListenedDays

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
    annualAvailableYears: getAvailableAnnualYears(nowMs),
    periodRangeLabel: range.label,
    periodTotalDays: range.totalDays,
    listenedDays,
    dailyBars,
    needLogin: !hasAnyData && codes.includes(301),
  }
}

export async function getTotalListenMinutes(): Promise<number | null> {
  const res = await callReportEndpoint('/eapi/content/activity/listen/data/total').catch(() => null)
  const data = asRecord(asRecord(res)?.data)
  return secondsOrMsToMinutes(
    data?.totalDuration ?? data?.duration ?? data?.listenDuration ?? data?.totalTime,
  )
}

export function parseAnnualFootprintItem(year: number, raw: unknown): AnnualFootprintItem | null {
  const root = asRecord(raw)
  const data = asRecord(root?.data)
  if (!data) return null
  const summary = asRecord(data.summary) ?? data
  const durationMinutes = secondsOrMsToMinutes(
    summary.totalListenDuration ?? summary.listenDuration ?? data.listenTime ?? data.totalDuration,
  )
  const songCount = readNum(
    summary.totalListenCount ?? data.songCount ?? data.totalCount ?? summary.songCount,
  )
  if (durationMinutes === null && songCount === null && !readStr(data.title ?? summary.title)) {
    return null
  }
  const topSong =
    normalizeReportSong(
      summary.mostListenSong ??
        summary.firstListenSong ??
        (Array.isArray(data.topSongs) ? data.topSongs[0] : null),
    ) ?? undefined
  const topArtist = asRecord(summary.favoriteArtist ?? summary.mostListenArtist)
  const topArtistName = readStr(topArtist?.artistName ?? topArtist?.name) ?? undefined
  const title = readStr(data.title ?? summary.title) ?? `${year} 年度听歌报告`
  const subtitle = readStr(data.subTitle ?? data.subtitle ?? summary.subTitle ?? data.keyword ?? data.mostTags) ?? undefined
  const keywords = readStr(data.mostTags ?? data.keyword) ?? undefined
  return {
    year,
    durationMinutes,
    songCount,
    title,
    subtitle,
    topSong,
    topArtistName,
    keywords,
  }
}

export async function getAnnualFootprints(years?: number[]): Promise<AnnualFootprintItem[]> {
  const targetYears = years ?? getAvailableAnnualYears()
  const settled = await Promise.allSettled(
    targetYears.map(async (year) => {
      const key = year <= 2019 ? 'userdata' : 'data'
      const raw = await callReportEndpoint(`/eapi/activity/summary/annual/${year}/${key}`)
      return parseAnnualFootprintItem(year, raw)
    }),
  )
  const out: AnnualFootprintItem[] = []
  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value) out.push(res.value)
  }
  return out
}

function isOkReportResponse(res: unknown): boolean {
  const rec = asRecord(res)
  if (!rec || rec.code !== 200 || rec.data === null || rec.data === undefined) return false
  if (Array.isArray(rec.data)) return rec.data.length > 0
  if (typeof rec.data === 'object') return Object.keys(rec.data).length > 0
  return true
}

async function callReportEndpoint(
  apiPath: string,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  let fallback: unknown = null
  if (window.electronAPI?.neteaseEapiPost) {
    for (const host of ['interface3.music.163.com', 'interface.music.163.com']) {
      try {
        const res = await window.electronAPI.neteaseEapiPost(host, apiPath, payload, MOBILE_EAPI_HEADERS)
        if (isOkReportResponse(res)) return res
        if (fallback === null) fallback = res
      } catch {
      }
    }
  }
  try {
    const weapiRes = await weapiPost(apiPath.replace(/^\/eapi\//, '/weapi/'), payload, MOBILE_EAPI_HEADERS)
    if (isOkReportResponse(weapiRes) || fallback === null) return weapiRes
  } catch {
  }
  return fallback
}

export async function getListeningReport(
  uid: number,
  options?: { period?: ReportPeriod; periodOffset?: number; annualYear?: number },
): Promise<ListeningReportBundle> {
  const nowMs = Date.now()
  const period = options?.period ?? 'week'
  const periodOffset = options?.periodOffset ?? 0
  const availableYears = getAvailableAnnualYears(nowMs)
  const annualYear = options?.annualYear ?? availableYears[0] ?? new Date(nowMs).getFullYear()
  const annualKey = annualYear <= 2019 ? 'userdata' : 'data'
  const range = computePeriodRange(period, periodOffset, nowMs)

  const reportPayload = { type: period, endTime: String(range.reportEndMs) }

  const results = await Promise.allSettled([
    getUserDetail(uid),
    callReportEndpoint('/eapi/content/activity/listen/data/total'),
    callReportEndpoint('/eapi/content/activity/listen/data/today/song/play/rank'),
    callReportEndpoint('/eapi/content/activity/listen/data/realtime/report', {
      type: period === 'year' ? 'month' : period,
    }),
    callReportEndpoint('/eapi/content/activity/listen/data/report', reportPayload).then(async (res) => {
      if (periodOffset === 0 && !isOkReportResponse(res)) {
        return callReportEndpoint('/eapi/content/activity/listen/data/report', { type: period })
      }
      return res
    }),
    callReportEndpoint('/eapi/content/activity/listen/data/year/report'),
    weapiPost(
      '/weapi/vipmusic/newrecord/weekflow',
      period === 'year'
        ? {
            startTime: range.startMs,
            endTime: range.endMs,
            type: 1,
            limit: 60,
          }
        : {},
    ),
    callReportEndpoint(`/eapi/activity/summary/annual/${annualYear}/${annualKey}`),
    getPlayRecordItems(uid, 1),
    getPlayRecordItems(uid, 0),
  ])

  const valueAt = <T>(idx: number, fallback: T): T =>
    results[idx].status === 'fulfilled' ? (results[idx].value as T) : fallback

  return parseListeningReportBundle({
    period,
    periodOffset,
    nowMs,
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
