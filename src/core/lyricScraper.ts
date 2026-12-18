import {
  getLyric,
  getSongArtistList,
  getSongDurationMs,
  searchMulti,
  type ExternalLyricCandidatePayload,
  type Song,
} from '../api/netease'
import { parseLrcWithTranslation, type LyricLine } from './lyricParser'

export type LyricScrapeSourceId = 'local' | 'netease' | 'kugou' | 'lrclib'
export type LyricScrapeNotifyMode = 'smart' | 'app' | 'system'

export type LyricScrapeSources = Record<LyricScrapeSourceId, boolean>

export interface LyricScrapeResult {
  lyrics: LyricLine[]
  source: LyricScrapeSourceId
  sourceLabel: string
  matchedTitle?: string
  matchedArtist?: string
  hasTranslation: boolean
}

interface TrackMatchHypothesis {
  title: string
  artists: string[]
  bias: number
}

export const DEFAULT_LYRIC_SCRAPE_SOURCES: LyricScrapeSources = {
  local: true,
  netease: true,
  kugou: true,
  lrclib: true,
}

const AUTO_SCRAPE_KEY = 'netease_player_auto_scrape_lyric'
const SCRAPE_NOTIFY_KEY = 'netease_player_lyric_scrape_notify'
const SCRAPE_NOTIFY_MODE_KEY = 'netease_player_lyric_scrape_notify_mode'
const SCRAPE_SOURCES_KEY = 'netease_player_lyric_scrape_sources'

const PLACEHOLDER_ARTISTS = new Set([
  '本地文件',
  '本地音乐',
  '未知歌手',
  'unknown',
  'unknown artist',
])

const DECORATIVE_BRACKET_RE =
  /[(（[【][^()（）[\]【】]*(?:feat\.|ft\.|live|remix|ver\.|version|explicit|acoustic|tv\s*size|伴奏|纯音乐|主题曲|片尾曲|片头曲|插曲|推广曲|宣传曲)[^()（）[\]【】]*[)）\]】]/gi
const ANY_BRACKET_RE = /[(（[【][^()（）[\]【】]*[)）\]】]/g
const INSTRUMENTAL_RE = /伴奏|instrumental|off\s*vocal|karaoke|纯音乐|没有填词|暂无歌词/i
const COVER_PAREN_RE = /^(.*?)\s*[(（]\s*(?:cover|翻唱|翻自|原唱)[:：\s]+([^()（）]+)[)）]\s*$/i
const QUOTED_TITLE_RE = /^[《「]([^》」]+)[》」]\s*[-—–·/]?\s*(.+)$/
const BRACKET_PREFIX_ARTIST_RE = /^[【[]([^】\]]+)[】\]]\s*(.+)$/
const BRACKET_NOISE_TAG_RE = /^(?:vip|hi-?res|sq|mq|lossless|flac|mp3|320k|mv|live|完整版|高音质|纯享版)$/i
const EMBEDDED_SEP_RE =
  /\s*[—–]+\s*|\s+[-/|｜]\s+|\s*[｜]\s*|(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])-(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])-(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/u

const scrapeResultCache = new Map<string, LyricScrapeResult | null>()

export function loadAutoScrapeLyricEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SCRAPE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveAutoScrapeLyricEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SCRAPE_KEY, String(enabled))
  } catch {
  }
}

export function loadLyricScrapeNotifyEnabled(): boolean {
  try {
    return localStorage.getItem(SCRAPE_NOTIFY_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveLyricScrapeNotifyEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SCRAPE_NOTIFY_KEY, String(enabled))
  } catch {
  }
}

export function loadLyricScrapeNotifyMode(): LyricScrapeNotifyMode {
  try {
    const raw = localStorage.getItem(SCRAPE_NOTIFY_MODE_KEY)
    if (raw === 'smart' || raw === 'app' || raw === 'system') return raw
  } catch {
  }
  return 'smart'
}

export function saveLyricScrapeNotifyMode(mode: LyricScrapeNotifyMode): void {
  try {
    localStorage.setItem(SCRAPE_NOTIFY_MODE_KEY, mode)
  } catch {
  }
}

export function loadLyricScrapeSources(): LyricScrapeSources {
  try {
    const raw = localStorage.getItem(SCRAPE_SOURCES_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LyricScrapeSources>
      return {
        local: parsed.local !== false,
        netease: parsed.netease !== false,
        kugou: parsed.kugou !== false,
        lrclib: parsed.lrclib !== false,
      }
    }
  } catch {
  }
  return { ...DEFAULT_LYRIC_SCRAPE_SOURCES }
}

export function saveLyricScrapeSources(sources: LyricScrapeSources): void {
  try {
    localStorage.setItem(SCRAPE_SOURCES_KEY, JSON.stringify(sources))
  } catch {
  }
}

function isPlaceholderArtist(name: string): boolean {
  return PLACEHOLDER_ARTISTS.has(name.trim().toLowerCase())
}

function stripDecorativeTitle(raw: string): string {
  const stripped = raw.replace(DECORATIVE_BRACKET_RE, ' ').replace(/\s+/g, ' ').trim()
  return stripped || raw.trim()
}

export function parseEmbeddedTitleArtist(
  rawTitle: string,
): { title: string; artist: string; bidirectional: boolean } | null {
  const trimmed = rawTitle.trim()
  if (!trimmed) return null

  const coverMatch = trimmed.match(COVER_PAREN_RE)
  if (coverMatch) {
    const t = stripDecorativeTitle(coverMatch[1].trim())
    const a = coverMatch[2].trim()
    if (t && a) return { title: t, artist: a, bidirectional: false }
  }

  const clean = stripDecorativeTitle(trimmed)

  const quotedMatch = clean.match(QUOTED_TITLE_RE)
  if (quotedMatch) {
    const t = quotedMatch[1].trim()
    const a = quotedMatch[2].trim()
    if (t && a) return { title: t, artist: a, bidirectional: false }
  }

  const bracketMatch = clean.match(BRACKET_PREFIX_ARTIST_RE)
  if (bracketMatch) {
    const prefix = bracketMatch[1].trim()
    const rest = bracketMatch[2].trim()
    if (prefix && rest && !BRACKET_NOISE_TAG_RE.test(prefix)) {
      return { title: rest, artist: prefix, bidirectional: true }
    }
  }

  const sepMatch = clean.match(EMBEDDED_SEP_RE)
  if (!sepMatch || sepMatch.index === undefined) return null

  const left = clean.slice(0, sepMatch.index).trim()
  const right = clean.slice(sepMatch.index + sepMatch[0].length).trim()
  if (!left || !right) return null

  return { title: left, artist: right, bidirectional: true }
}

function buildTrackQueryPlan(song: Song): {
  searchTitle: string
  searchArtist: string
  swappedSearchTitle: string
  swappedSearchArtist: string
  hypotheses: TrackMatchHypothesis[]
} {
  const cleanTitle = stripDecorativeTitle(song.name)
  const rawArtists = getSongArtistList(song)
    .map((a) => a.name.trim())
    .filter((name) => Boolean(name) && !isPlaceholderArtist(name))

  const embedded = parseEmbeddedTitleArtist(song.name)
  if (embedded) {
    const hypotheses: TrackMatchHypothesis[] = [
      { title: embedded.title, artists: [embedded.artist], bias: 0 },
    ]
    if (embedded.bidirectional) {
      hypotheses.push({ title: embedded.artist, artists: [embedded.title], bias: -4 })
    }
    hypotheses.push({ title: cleanTitle, artists: rawArtists, bias: -2 })
    return {
      searchTitle: embedded.title,
      searchArtist: embedded.artist,
      swappedSearchTitle: embedded.bidirectional ? embedded.artist : '',
      swappedSearchArtist: embedded.bidirectional ? embedded.title : '',
      hypotheses,
    }
  }

  const hypotheses: TrackMatchHypothesis[] = [{ title: cleanTitle, artists: rawArtists, bias: 0 }]
  if (song.id < 0 && rawArtists.length > 0) {
    hypotheses.push({
      title: rawArtists.join(' '),
      artists: [cleanTitle],
      bias: -6,
    })
  }
  return {
    searchTitle: cleanTitle,
    searchArtist: rawArtists[0] ?? '',
    swappedSearchTitle: song.id < 0 && rawArtists.length > 0 ? rawArtists[0] : '',
    swappedSearchArtist: song.id < 0 && rawArtists.length > 0 ? cleanTitle : '',
    hypotheses,
  }
}

function normalizeComparable(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getBigrams(text: string): Set<string> {
  const compact = text.replace(/\s+/g, '')
  const set = new Set<string>()
  if (compact.length <= 1) {
    if (compact) set.add(compact)
    return set
  }
  for (let i = 0; i < compact.length - 1; i++) {
    set.add(compact.slice(i, i + 2))
  }
  return set
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const sa = getBigrams(a)
  const sb = getBigrams(b)
  if (sa.size === 0 || sb.size === 0) return 0
  let overlap = 0
  for (const item of sa) {
    if (sb.has(item)) overlap += 1
  }
  return (2 * overlap) / (sa.size + sb.size)
}

function computeTitleScore(targetRaw: string, candRaw: string): number {
  const normT = normalizeComparable(targetRaw)
  const normC = normalizeComparable(candRaw)
  if (!normT || !normC) return 0
  if (normT === normC) return 56

  const coreT = normalizeComparable(targetRaw.replace(ANY_BRACKET_RE, ' '))
  const coreC = normalizeComparable(candRaw.replace(ANY_BRACKET_RE, ' '))
  if (coreT && coreC && coreT === coreC) return 46

  const sim = Math.max(diceSimilarity(normT, normC), coreT && coreC ? diceSimilarity(coreT, coreC) : 0)
  if (
    Math.min(normT.length, normC.length) >= 3 &&
    (normT.includes(normC) || normC.includes(normT))
  ) {
    return Math.max(30, Math.round(sim * 42))
  }
  if (sim >= 0.58) {
    return Math.round(sim * 40)
  }
  return 0
}

function splitArtistTokens(rawList: string[]): string[] {
  const out: string[] = []
  for (const entry of rawList) {
    for (const part of entry.split(/[/,&、;×x]|(?:\s+(?:feat\.?|ft\.?|with)\s+)/i)) {
      const cleaned = normalizeComparable(part)
      if (cleaned && !isPlaceholderArtist(cleaned)) {
        out.push(cleaned)
      }
    }
  }
  return Array.from(new Set(out))
}

function computeArtistScore(targetArtists: string[], candArtists: string[]): number {
  const targetTokens = splitArtistTokens(targetArtists)
  if (targetTokens.length === 0) return 0
  const candTokens = splitArtistTokens(candArtists)
  if (candTokens.length === 0) return -10

  for (const t of targetTokens) {
    for (const c of candTokens) {
      if (t === c) return 30
      if (Math.min(t.length, c.length) >= 2 && (t.includes(c) || c.includes(t))) {
        return 24
      }
      if (diceSimilarity(t, c) >= 0.72) {
        return 20
      }
    }
  }
  return -36
}

function computeDurationScore(targetSec: number, candSec: number): number {
  if (targetSec <= 0 || candSec <= 0) return 0
  const diff = Math.abs(targetSec - candSec)
  if (diff <= 2) return 26
  if (diff <= 5) return 16
  if (diff <= 12) return 5
  if (diff <= 22) return -12
  return -48
}

function scorePair(
  targetTitle: string,
  targetArtists: string[],
  targetDurSec: number,
  candTitle: string,
  candArtists: string[],
  candDurSec: number,
): number {
  if (!INSTRUMENTAL_RE.test(targetTitle) && INSTRUMENTAL_RE.test(candTitle)) {
    return -100
  }
  const titleScore = computeTitleScore(targetTitle, candTitle)
  if (titleScore < 26) return -100

  const artistScore = computeArtistScore(targetArtists, candArtists)
  const durationScore = computeDurationScore(targetDurSec, candDurSec)
  const exactTitleAndDuration =
    titleScore >= 46 && targetDurSec > 0 && candDurSec > 0 && Math.abs(targetDurSec - candDurSec) <= 3
  const effectiveArtistScore =
    artistScore < 0 && exactTitleAndDuration ? -15 : artistScore
  if (targetArtists.length > 0 && effectiveArtistScore < -20) {
    return -100
  }
  return titleScore + effectiveArtistScore + durationScore
}

function scoreAgainstHypotheses(
  hypotheses: TrackMatchHypothesis[],
  targetDurSec: number,
  candTitle: string,
  candArtists: string[],
  candDurSec: number,
): number {
  let best = -100
  for (const h of hypotheses) {
    const score = scorePair(h.title, h.artists, targetDurSec, candTitle, candArtists, candDurSec)
    if (score > -100) {
      best = Math.max(best, score + h.bias)
    }
  }
  return best
}

function isValidScrapedLines(lines: LyricLine[], isLocal = false): boolean {
  if (lines.length === 0) return false
  if (isLocal) return true
  if (lines.length < 3) {
    const joined = lines.map((l) => l.text).join(' ')
    if (INSTRUMENTAL_RE.test(joined)) return false
    if (lines.length < 2) return false
  }
  return true
}

export function hasScrapableSources(sources: LyricScrapeSources): boolean {
  return sources.local || sources.netease || sources.kugou || sources.lrclib
}

async function scrapeFromNetease(
  song: Song,
  queryPlan: ReturnType<typeof buildTrackQueryPlan>,
  durationSec: number,
): Promise<{ result: LyricScrapeResult; score: number } | null> {
  const queries = Array.from(
    new Set(
      [
        [queryPlan.searchTitle, queryPlan.searchArtist].filter(Boolean).join(' ').trim(),
        queryPlan.searchTitle,
      ].filter(Boolean),
    ),
  )

  for (const query of queries) {
    const searchRes = await searchMulti(query, 1, 8, 0).catch(() => null)
    const found = searchRes?.songs ?? []
    const ranked = found
      .filter((cand) => cand.id && cand.id !== song.id)
      .map((cand) => {
        const candArtists = getSongArtistList(cand)
          .map((a) => a.name)
          .filter(Boolean)
        const candDurSec = Math.round(getSongDurationMs(cand) / 1000)
        const score = scoreAgainstHypotheses(
          queryPlan.hypotheses,
          durationSec,
          cand.name,
          candArtists,
          candDurSec,
        )
        return { cand, candArtists, score }
      })
      .filter((item) => item.score >= 52)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)

    for (const item of ranked) {
      const data = await getLyric(item.cand.id).catch(() => null)
      if (!data || data.pureMusic) continue
      const parsed = parseLrcWithTranslation(data.lrc, data.tlyric, data.romalrc, data.yrc)
      if (!isValidScrapedLines(parsed, false)) continue
      const hasTranslation = parsed.some((l) => Boolean(l.translation))
      const hasRichSync = parsed.some((l) => Boolean(l.words?.length)) || hasTranslation
      return {
        score: item.score + (hasRichSync ? 8 : 4),
        result: {
          lyrics: parsed,
          source: 'netease',
          sourceLabel: '网易云曲库',
          matchedTitle: item.cand.name,
          matchedArtist: item.candArtists.join(' / '),
          hasTranslation,
        },
      }
    }
  }

  return null
}

async function fallbackWebLrclib(
  title: string,
  artist: string,
): Promise<ExternalLyricCandidatePayload[]> {
  try {
    const url = artist
      ? `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`
      : `https://lrclib.net/api/search?q=${encodeURIComponent(title)}`
    const res = await fetch(url)
    if (!res.ok) return []
    const items = (await res.json()) as Array<{
      trackName?: string
      artistName?: string
      duration?: number
      syncedLyrics?: string
    }>
    if (!Array.isArray(items)) return []
    return items
      .filter((it) => typeof it?.syncedLyrics === 'string' && it.syncedLyrics.trim())
      .slice(0, 6)
      .map((it) => ({
        source: 'lrclib' as const,
        sourceLabel: 'LRCLIB',
        title: String(it.trackName || title),
        artist: String(it.artistName || ''),
        durationSec: Number(it.duration || 0),
        lrc: String(it.syncedLyrics || ''),
      }))
  } catch {
    return []
  }
}

async function scrapeFromExternal(
  queryPlan: ReturnType<typeof buildTrackQueryPlan>,
  durationSec: number,
  sources: LyricScrapeSources,
): Promise<{ result: LyricScrapeResult; score: number } | null> {
  if (!sources.kugou && !sources.lrclib) return null

  let candidates: ExternalLyricCandidatePayload[] = []

  const evaluateCandidates = (list: ExternalLyricCandidatePayload[]) => {
    let best: { result: LyricScrapeResult; score: number } | null = null
    for (const cand of list) {
      const candArtists = cand.artist ? [cand.artist] : []
      const score = scoreAgainstHypotheses(
        queryPlan.hypotheses,
        durationSec,
        cand.title,
        candArtists,
        cand.durationSec,
      )
      if (score < 52) continue
      const parsed = parseLrcWithTranslation(cand.lrc)
      if (!isValidScrapedLines(parsed, false)) continue
      const rankScore = score + Math.min(6, Math.floor(parsed.length / 8))
      if (!best || rankScore > best.score) {
        best = {
          score: rankScore,
          result: {
            lyrics: parsed,
            source: cand.source,
            sourceLabel: cand.sourceLabel,
            matchedTitle: cand.title,
            matchedArtist: cand.artist,
            hasTranslation: false,
          },
        }
      }
    }
    return best
  }

  if (window.electronAPI?.scrapeExternalLyric) {
    const res = await window.electronAPI
      .scrapeExternalLyric({
        title: queryPlan.searchTitle,
        artist: queryPlan.searchArtist,
        durationSec,
        sources: {
          kugou: sources.kugou,
          lrclib: sources.lrclib,
        },
      })
      .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] }))
    candidates = Array.isArray(res?.candidates) ? res.candidates : []
    let best = evaluateCandidates(candidates)

    if (
      (!best || best.score < 66) &&
      queryPlan.swappedSearchTitle &&
      queryPlan.swappedSearchArtist
    ) {
      const swappedRes = await window.electronAPI
        .scrapeExternalLyric({
          title: queryPlan.swappedSearchTitle,
          artist: queryPlan.swappedSearchArtist,
          durationSec,
          sources: {
            kugou: sources.kugou,
            lrclib: sources.lrclib,
          },
        })
        .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] }))
      const swappedBest = evaluateCandidates(
        Array.isArray(swappedRes?.candidates) ? swappedRes.candidates : [],
      )
      if (swappedBest && (!best || swappedBest.score > best.score)) {
        best = swappedBest
      }
    }
    return best
  }

  if (sources.lrclib) {
    candidates = await fallbackWebLrclib(queryPlan.searchTitle, queryPlan.searchArtist)
    let best = evaluateCandidates(candidates)
    if (!best && queryPlan.swappedSearchTitle && queryPlan.swappedSearchArtist) {
      const swappedCands = await fallbackWebLrclib(
        queryPlan.swappedSearchTitle,
        queryPlan.swappedSearchArtist,
      )
      best = evaluateCandidates(swappedCands)
    }
    return best
  }

  return null
}

export async function scrapeLyricsForSong(
  song: Song,
  options: {
    filePath?: string | null
    durationSec?: number
    sources: LyricScrapeSources
    force?: boolean
  },
): Promise<LyricScrapeResult | null> {
  const { filePath, durationSec = 0, sources, force = false } = options
  if (!hasScrapableSources(sources)) return null

  const queryPlan = buildTrackQueryPlan(song)
  const effectiveDurSec =
    getSongDurationMs(song) > 0
      ? Math.round(getSongDurationMs(song) / 1000)
      : Math.round(durationSec)

  const sourceMask = `${Number(sources.local)}${Number(sources.netease)}${Number(sources.kugou)}${Number(sources.lrclib)}`
  const cacheKey = `${song.id > 0 ? song.id : filePath || song.name}::${queryPlan.searchTitle}::${queryPlan.searchArtist}::${sourceMask}`

  if (!force && scrapeResultCache.has(cacheKey)) {
    return scrapeResultCache.get(cacheKey) ?? null
  }

  if (sources.local && filePath && window.electronAPI?.readLocalLrc) {
    const localRes = await window.electronAPI.readLocalLrc(filePath).catch(() => null)
    if (localRes?.ok && localRes.lrc) {
      const parsed = parseLrcWithTranslation(localRes.lrc)
      if (isValidScrapedLines(parsed, true)) {
        const result: LyricScrapeResult = {
          lyrics: parsed,
          source: 'local',
          sourceLabel: '本地 LRC',
          matchedTitle: queryPlan.searchTitle,
          matchedArtist: queryPlan.searchArtist,
          hasTranslation: false,
        }
        scrapeResultCache.set(cacheKey, result)
        return result
      }
    }
  }

  const onlineTasks: Array<Promise<{ result: LyricScrapeResult; score: number } | null>> = []
  if (sources.netease) {
    onlineTasks.push(scrapeFromNetease(song, queryPlan, effectiveDurSec))
  }
  if (sources.kugou || sources.lrclib) {
    onlineTasks.push(scrapeFromExternal(queryPlan, effectiveDurSec, sources))
  }

  const settled = await Promise.allSettled(onlineTasks)
  let winner: { result: LyricScrapeResult; score: number } | null = null
  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      if (!winner || entry.value.score > winner.score) {
        winner = entry.value
      }
    }
  }

  const finalResult = winner?.result ?? null
  scrapeResultCache.set(cacheKey, finalResult)
  return finalResult
}
