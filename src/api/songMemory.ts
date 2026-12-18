import { weapiPost } from './client'

export interface FirstListenMilestone {
  dateText: string
  formattedDate: string
  shortDate: string
  weekday: string
  daysAgo: number
  companionshipDays: number
  season: string | null
  period: string | null
  desc: string | null
}

export interface PlayMostMilestone {
  dateText: string
  formattedDate: string
  count: number
}

export interface SongWikiSummary {
  genres: string[]
  tags: string[]
  languages: string[]
  bpm: string | null
  awards: string[]
  entertainments: string[]
}

export interface SongMemoryNote {
  title: string
  subtitle?: string
  description?: string
}

export interface SongMemoryStats {
  songId: number
  firstListen: FirstListenMilestone | null
  totalPlayCount: number | null
  totalDurationMinutes: number | null
  estimatedDurationMinutes: number | null
  playMost: PlayMostMilestone | null
  firstLikeDate: string | null
  redHeartCount: number | null
  redHeartDesc: string | null
  extraNotes: SongMemoryNote[]
  wiki: SongWikiSummary
  needLogin: boolean
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const
const MOBILE_EAPI_HEADERS = {
  os: 'android',
  appver: '9.2.70',
  osver: '14',
}

interface ParsedCalendarDate {
  dateText: string
  formattedDate: string
  shortDate: string
  weekday: string
  daysAgo: number
  companionshipDays: number
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function parseCalendarDate(raw: unknown, nowMs = Date.now()): ParsedCalendarDate | null {
  let year = 0
  let month = 0
  let day = 0

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e11 ? raw * 1000 : raw
    const d = new Date(ms)
    if (Number.isNaN(d.getTime())) return null
    year = d.getFullYear()
    month = d.getMonth() + 1
    day = d.getDate()
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^\d{10,13}$/.test(trimmed)) {
      return parseCalendarDate(Number(trimmed), nowMs)
    }
    const ymdMatch = trimmed.match(/(\d{4})[-./年](\d{1,2})[-./月](\d{1,2})日?(?=\s|$|T|[^\d])/)
    if (ymdMatch) {
      year = Number(ymdMatch[1])
      month = Number(ymdMatch[2])
      day = Number(ymdMatch[3])
    } else {
      const parsed = new Date(trimmed)
      if (Number.isNaN(parsed.getTime())) return null
      year = parsed.getFullYear()
      month = parsed.getMonth() + 1
      day = parsed.getDate()
    }
  } else {
    return null
  }

  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }

  const targetDate = new Date(year, month - 1, day)
  if (
    targetDate.getFullYear() !== year ||
    targetDate.getMonth() !== month - 1 ||
    targetDate.getDate() !== day
  ) {
    return null
  }

  const now = new Date(nowMs)
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const targetMidnight = targetDate.getTime()
  const daysAgo = Math.max(0, Math.round((todayMidnight - targetMidnight) / 86_400_000))

  return {
    dateText: `${year}-${pad2(month)}-${pad2(day)}`,
    formattedDate: `${year} 年 ${month} 月 ${day} 日`,
    shortDate: `${year}.${pad2(month)}.${pad2(day)}`,
    weekday: WEEKDAYS[targetDate.getDay()],
    daysAgo,
    companionshipDays: daysAgo + 1,
  }
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null
}

function readString(val: unknown): string | null {
  if (typeof val !== 'string') return null
  const trimmed = val.trim()
  return trimmed ? trimmed : null
}

function readNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() && Number.isFinite(Number(val))) return Number(val)
  return null
}

function extractUiTexts(uiElement: unknown): {
  title: string | null
  subtitles: string[]
  descriptions: string[]
} {
  const ui = asRecord(uiElement)
  if (!ui) return { title: null, subtitles: [], descriptions: [] }
  const mainTitle = asRecord(ui.mainTitle)
  const title = readString(mainTitle?.title)
  const subtitles = Array.isArray(ui.subTitles)
    ? ui.subTitles
        .map((item) => readString(asRecord(item)?.title))
        .filter((s): s is string => Boolean(s))
    : []
  const descriptions = Array.isArray(ui.descriptions)
    ? ui.descriptions
        .map((item) => {
          const rec = asRecord(item)
          return readString(rec?.description) ?? readString(rec?.title)
        })
        .filter((s): s is string => Boolean(s))
    : []
  return { title, subtitles, descriptions }
}

function pushUnique(list: string[], value: string | null) {
  if (!value || list.includes(value)) return
  list.push(value)
}

export function parseSongListenMemory(input: {
  songId: number
  infoRes?: unknown
  blockRes?: unknown
  redRes?: unknown
  songDurationMs?: number
  nowMs?: number
}): SongMemoryStats {
  const { songId, infoRes, blockRes, redRes, songDurationMs = 0, nowMs = Date.now() } = input
  const infoRoot = asRecord(infoRes)
  const blockRoot = asRecord(blockRes)
  const redRoot = asRecord(redRes)

  const infoCode = readNumber(infoRoot?.code)
  const blockCode = readNumber(blockRoot?.code)

  const infoData = asRecord(infoRoot?.data)
  const blockData = asRecord(blockRoot?.data)
  const redData = asRecord(redRoot?.data)

  let firstListenDto = asRecord(infoData?.musicFirstListenDto)
  let totalPlayDto = asRecord(infoData?.musicTotalPlayDto)
  let playMostDto = asRecord(infoData?.musicPlayMostDto)
  const likeDto = asRecord(infoData?.musicLikeSongDto)

  const wiki: SongWikiSummary = {
    genres: [],
    tags: [],
    languages: [],
    bpm: null,
    awards: [],
    entertainments: [],
  }
  const extraNotes: SongMemoryNote[] = []
  let fallbackFirstUiText: { title: string | null; subtitle?: string; description?: string } | null = null

  const blocks = Array.isArray(blockData?.blocks) ? blockData.blocks : []
  for (const rawBlock of blocks) {
    const block = asRecord(rawBlock)
    if (!block) continue
    const blockCodeName = readString(block.code) ?? ''
    const creatives = Array.isArray(block.creatives) ? block.creatives : []

    if (blockCodeName === 'SONG_PLAY_ABOUT_MUSIC_MEMORY') {
      for (const rawCreative of creatives) {
        const creative = asRecord(rawCreative)
        if (!creative) continue
        const creativeUi = extractUiTexts(creative.uiElement)
        const resources = Array.isArray(creative.resources) ? creative.resources : []

        for (const rawRes of resources) {
          const res = asRecord(rawRes)
          if (!res) continue
          const resType = readString(res.resourceType) ?? ''
          const ext = asRecord(res.resourceExt)
          const resUi = extractUiTexts(res.uiElement)
          const title = resUi.title ?? creativeUi.title
          const subtitle = resUi.subtitles.join(' · ') || creativeUi.subtitles.join(' · ') || undefined
          const description =
            resUi.descriptions.join(' ') || creativeUi.descriptions.join(' ') || undefined

          if (!firstListenDto && asRecord(ext?.musicFirstListenDto)) {
            firstListenDto = asRecord(ext?.musicFirstListenDto)
          } else if (resType === 'FIRST_LISTEN') {
            if (!firstListenDto && ext) firstListenDto = ext
            if (!fallbackFirstUiText && (title || subtitle || description)) {
              fallbackFirstUiText = { title, subtitle, description }
            }
          }

          if (!totalPlayDto && asRecord(ext?.musicTotalPlayDto)) {
            totalPlayDto = asRecord(ext?.musicTotalPlayDto)
          } else if (resType === 'TOTAL_PLAY' && !totalPlayDto && ext) {
            totalPlayDto = ext
          }

          if (!playMostDto && asRecord(ext?.musicPlayMostDto)) {
            playMostDto = asRecord(ext?.musicPlayMostDto)
          } else if (resType === 'PLAY_MOST' && !playMostDto && ext) {
            playMostDto = ext
          }

          if (
            resType !== 'FIRST_LISTEN' &&
            resType !== 'TOTAL_PLAY' &&
            resType !== 'PLAY_MOST' &&
            title
          ) {
            extraNotes.push({ title, subtitle, description })
          }
        }
      }
    } else if (blockCodeName === 'SONG_PLAY_ABOUT_SONG_BASIC') {
      for (const rawCreative of creatives) {
        const creative = asRecord(rawCreative)
        if (!creative) continue
        const creativeType = readString(creative.creativeType) ?? ''
        const resources = Array.isArray(creative.resources) ? creative.resources : []
        for (const rawRes of resources) {
          const res = asRecord(rawRes)
          if (!res) continue
          const resUi = extractUiTexts(res.uiElement)
          if (!resUi.title) continue
          if (creativeType === 'songTag') {
            pushUnique(wiki.genres, resUi.title)
          } else if (creativeType === 'songBizTag') {
            pushUnique(wiki.tags, resUi.title)
          } else if (creativeType === 'language') {
            pushUnique(wiki.languages, resUi.title)
          } else if (creativeType === 'bpm' && !wiki.bpm) {
            wiki.bpm = resUi.title
          } else if (creativeType === 'songAward') {
            const label = resUi.subtitles.length > 0
              ? `${resUi.title}（${resUi.subtitles.join(' ')}）`
              : resUi.title
            pushUnique(wiki.awards, label)
          } else if (creativeType === 'entertainment') {
            pushUnique(wiki.entertainments, resUi.title)
          }
        }
      }
    }
  }

  let firstListen: FirstListenMilestone | null = null
  const rawFirstDate =
    firstListenDto?.date ??
    firstListenDto?.firstListenTime ??
    firstListenDto?.time ??
    firstListenDto?.timestamp ??
    fallbackFirstUiText?.title
  const parsedFirst = parseCalendarDate(rawFirstDate, nowMs)
  if (parsedFirst) {
    firstListen = {
      ...parsedFirst,
      season: readString(firstListenDto?.season),
      period: readString(firstListenDto?.period),
      desc:
        readString(firstListenDto?.desc) ??
        readString(firstListenDto?.text) ??
        readString(fallbackFirstUiText?.description) ??
        readString(fallbackFirstUiText?.subtitle),
    }
  }

  const totalPlayCount = readNumber(totalPlayDto?.playCount)
  const rawDuration = readNumber(totalPlayDto?.duration)
  const totalDurationMinutes =
    rawDuration !== null && rawDuration > 0 ? Math.round(rawDuration) : null
  const estimatedDurationMinutes =
    totalDurationMinutes === null && totalPlayCount && totalPlayCount > 0 && songDurationMs > 0
      ? Math.max(1, Math.round((songDurationMs / 60_000) * totalPlayCount))
      : null

  let playMost: PlayMostMilestone | null = null
  const mostCount = readNumber(playMostDto?.mostPlayedCount ?? playMostDto?.playCount ?? playMostDto?.count)
  const parsedMostDate = parseCalendarDate(playMostDto?.date, nowMs)
  if (parsedMostDate && mostCount && mostCount > 0) {
    playMost = {
      dateText: parsedMostDate.dateText,
      formattedDate: parsedMostDate.formattedDate,
      count: mostCount,
    }
  }

  const parsedLikeDate = parseCalendarDate(likeDto?.likeTime ?? likeDto?.date, nowMs)
  const firstLikeDate = parsedLikeDate?.formattedDate ?? null

  const redHeartCount = readNumber(redData?.count)
  const redHeartDesc = readString(redData?.countDesc)

  const hasPersonalMemory = Boolean(
    firstListen || totalPlayCount !== null || playMost || extraNotes.length > 0,
  )
  const needLogin = !hasPersonalMemory && (infoCode === 301 || blockCode === 301)

  return {
    songId,
    firstListen,
    totalPlayCount,
    totalDurationMinutes,
    estimatedDurationMinutes,
    playMost,
    firstLikeDate,
    redHeartCount,
    redHeartDesc,
    extraNotes,
    wiki,
    needLogin,
  }
}

async function postSongMemoryEapi(
  apiPath: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  if (window.electronAPI?.neteaseEapiPost) {
    let lastError: unknown
    for (const host of ['interface3.music.163.com', 'interface.music.163.com']) {
      try {
        return await window.electronAPI.neteaseEapiPost(host, apiPath, payload, MOBILE_EAPI_HEADERS)
      } catch (err) {
        lastError = err
      }
    }
    throw lastError instanceof Error ? lastError : new Error('请求失败')
  }

  const weapiPath = apiPath.replace(/^\/eapi\//, '/weapi/')
  return weapiPost(weapiPath, payload, MOBILE_EAPI_HEADERS)
}

const memoryCache = new Map<string, SongMemoryStats>()
const inFlightMemory = new Map<string, Promise<SongMemoryStats>>()

export function getCachedSongListenMemory(
  songId: number,
  userId?: number | null,
): SongMemoryStats | undefined {
  return memoryCache.get(`${userId ?? 0}:${songId}`)
}

export function clearSongListenMemoryCache(songId?: number, userId?: number | null): void {
  if (songId === undefined) {
    memoryCache.clear()
    return
  }
  memoryCache.delete(`${userId ?? 0}:${songId}`)
}

export async function getSongListenMemory(
  songId: number,
  options?: {
    songDurationMs?: number
    userId?: number | null
    force?: boolean
  },
): Promise<SongMemoryStats> {
  const { songDurationMs = 0, userId = null, force = false } = options ?? {}
  if (!songId || songId <= 0) {
    return parseSongListenMemory({ songId })
  }

  const cacheKey = `${userId ?? 0}:${songId}`
  if (!force) {
    const cached = memoryCache.get(cacheKey)
    if (cached) return cached
    const pending = inFlightMemory.get(cacheKey)
    if (pending) return pending
  }

  const task = (async () => {
    const payload = { songId: String(songId) }
    const [infoOutcome, blockOutcome, redOutcome] = await Promise.allSettled([
      postSongMemoryEapi('/eapi/content/activity/music/first/listen/info', payload),
      postSongMemoryEapi('/eapi/song/play/about/block/page', payload),
      postSongMemoryEapi('/eapi/song/red/count', payload),
    ])

    if (infoOutcome.status === 'rejected' && blockOutcome.status === 'rejected') {
      throw infoOutcome.reason instanceof Error
        ? infoOutcome.reason
        : new Error('加载回忆坐标失败')
    }

    const infoRes = infoOutcome.status === 'fulfilled' ? infoOutcome.value : null
    const blockRes = blockOutcome.status === 'fulfilled' ? blockOutcome.value : null
    const redRes = redOutcome.status === 'fulfilled' ? redOutcome.value : null

    const stats = parseSongListenMemory({
      songId,
      infoRes,
      blockRes,
      redRes,
      songDurationMs,
    })

    if (!stats.needLogin && (infoRes || blockRes)) {
      memoryCache.set(cacheKey, stats)
    }
    return stats
  })().finally(() => {
    if (inFlightMemory.get(cacheKey) === task) {
      inFlightMemory.delete(cacheKey)
    }
  })

  inFlightMemory.set(cacheKey, task)
  return task
}
