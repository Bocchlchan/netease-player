import {
  getLyric,
  getSongArtistList,
  getSongDurationMs,
  searchMulti,
  type ExternalLyricCandidatePayload,
  type ExternalLyricSourceId,
  type Song,
} from '../api/netease'
import {
  isWordSyncedLyrics,
  mergeAuxLyrics,
  parseRichLyric,
  type LyricFormat,
  type LyricLine,
} from './lyricParser'
import {
  hasHanChars,
  loadSimplifiedConverter,
  loadTraditionalConverter,
} from './lyricScript'
import { restoreMaskedText } from './lyricUncensor'

export type LyricScrapeSourceId = 'local' | 'amll' | 'netease' | 'qq' | 'kugou' | 'kuwo' | 'lrclib' | 'youtube'
export type LyricScrapeNotifyMode = 'smart' | 'app' | 'system'

export type LyricScrapeSources = Record<LyricScrapeSourceId, boolean>

export const LYRIC_SOURCE_OPTIONS: ReadonlyArray<{ id: LyricScrapeSourceId; label: string; wordSync?: boolean }> = [
  { id: 'local', label: '本地文件' },
  { id: 'amll', label: 'AMLL 逐字库', wordSync: true },
  { id: 'netease', label: '网易云曲库', wordSync: true },
  { id: 'qq', label: 'QQ 音乐', wordSync: true },
  { id: 'kugou', label: '酷狗音乐', wordSync: true },
  { id: 'kuwo', label: '酷我音乐', wordSync: true },
  { id: 'lrclib', label: 'LRCLIB' },
  { id: 'youtube', label: 'YouTube' },
]

export interface LyricScrapeResult {
  lyrics: LyricLine[]
  source: LyricScrapeSourceId
  sourceLabel: string
  hasTranslation: boolean
  hasWordSync: boolean
}

interface TrackMatchHypothesis {
  title: string
  artists: string[]
  bias: number
}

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

function isPlaceholderArtist(name: string): boolean {
  return PLACEHOLDER_ARTISTS.has(name.trim().toLowerCase())
}

function stripDecorativeTitle(raw: string): string {
  const unmasked = restoreMaskedText(raw)
  const stripped = unmasked.replace(DECORATIVE_BRACKET_RE, ' ').replace(/\s+/g, ' ').trim()
  return stripped || unmasked.trim()
}

function parseEmbeddedTitleArtist(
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

function normalizeComparable(raw: string, normalizeScript?: (text: string) => string): string {
  const scripted = normalizeScript ? normalizeScript(raw) : raw
  return scripted
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function loadScriptHelpers(
  title: string,
  artist: string,
): Promise<{
  toSimplified?: (text: string) => string
  tradTitle: string
  tradArtist: string
}> {
  if (!hasHanChars(title) && !hasHanChars(artist)) {
    return { tradTitle: title, tradArtist: artist }
  }
  const [toSimplified, toTraditional] = await Promise.all([
    loadSimplifiedConverter(),
    loadTraditionalConverter(),
  ])
  return {
    toSimplified: toSimplified ?? undefined,
    tradTitle: toTraditional ? toTraditional(title) : title,
    tradArtist: toTraditional ? toTraditional(artist) : artist,
  }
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

function computeTitleScore(
  targetRaw: string,
  candRaw: string,
  normalizeScript?: (text: string) => string,
): number {
  const normT = normalizeComparable(restoreMaskedText(targetRaw), normalizeScript)
  const normC = normalizeComparable(restoreMaskedText(candRaw), normalizeScript)
  if (!normT || !normC) return 0
  if (normT === normC) return 56

  const coreT = normalizeComparable(restoreMaskedText(targetRaw).replace(ANY_BRACKET_RE, ' '), normalizeScript)
  const coreC = normalizeComparable(restoreMaskedText(candRaw).replace(ANY_BRACKET_RE, ' '), normalizeScript)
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

function splitArtistTokens(
  rawList: string[],
  normalizeScript?: (text: string) => string,
): string[] {
  const out: string[] = []
  for (const entry of rawList) {
    for (const part of entry.split(/[/,&、;×x]|(?:\s+(?:feat\.?|ft\.?|with)\s+)/i)) {
      const cleaned = normalizeComparable(part, normalizeScript)
      if (cleaned && !isPlaceholderArtist(cleaned)) {
        out.push(cleaned)
      }
    }
  }
  return Array.from(new Set(out))
}

function computeArtistScore(
  targetArtists: string[],
  candArtists: string[],
  normalizeScript?: (text: string) => string,
): number {
  const targetTokens = splitArtistTokens(targetArtists, normalizeScript)
  if (targetTokens.length === 0) return 0
  const candTokens = splitArtistTokens(candArtists, normalizeScript)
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
  normalizeScript?: (text: string) => string,
): number {
  if (!INSTRUMENTAL_RE.test(targetTitle) && INSTRUMENTAL_RE.test(candTitle)) {
    return -100
  }
  const titleScore = computeTitleScore(targetTitle, candTitle, normalizeScript)
  if (titleScore < 26) return -100

  const artistScore = computeArtistScore(targetArtists, candArtists, normalizeScript)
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
  normalizeScript?: (text: string) => string,
): number {
  let best = -100
  for (const h of hypotheses) {
    const score = scorePair(
      h.title,
      h.artists,
      targetDurSec,
      candTitle,
      candArtists,
      candDurSec,
      normalizeScript,
    )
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

function scoreLyricRichness(lines: LyricLine[]): {
  bonus: number
  hasWordSync: boolean
  hasTranslation: boolean
} {
  const hasWordSync = isWordSyncedLyrics(lines)
  const hasTranslation = lines.some((l) => Boolean(l.translation?.trim()))
  const hasRomaji = lines.some((l) => Boolean(l.romaji?.trim()))
  const bonus =
    (hasWordSync ? 20 : 0) +
    (hasTranslation ? 6 : 0) +
    (hasRomaji ? 2 : 0) +
    Math.min(6, Math.floor(lines.length / 8))
  return { bonus, hasWordSync, hasTranslation }
}

export function hasScrapableSources(sources: LyricScrapeSources): boolean {
  return (
    sources.local ||
    sources.amll ||
    sources.netease ||
    sources.qq ||
    sources.kugou ||
    sources.kuwo ||
    sources.lrclib ||
    sources.youtube
  )
}

function hasExternalSources(
  sources: Pick<LyricScrapeSources, ExternalLyricSourceId>,
): boolean {
  return (
    sources.amll ||
    sources.qq ||
    sources.kugou ||
    sources.kuwo ||
    sources.lrclib ||
    sources.youtube
  )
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
        return { cand, score }
      })
      .filter((item) => item.score >= 52)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)

    for (const item of ranked) {
      const data = await getLyric(item.cand.id).catch(() => null)
      if (!data || data.pureMusic) continue
      const parsed = parseRichLyric(data.lrc, undefined, data.tlyric, data.romalrc, data.yrc)
      if (!isValidScrapedLines(parsed, false)) continue
      const { bonus, hasWordSync, hasTranslation } = scoreLyricRichness(parsed)
      return {
        score: item.score + bonus,
        result: {
          lyrics: parsed,
          source: 'netease',
          sourceLabel: '网易云曲库',
          hasTranslation,
          hasWordSync,
        },
      }
    }
  }

  return null
}

async function fallbackWebLrclib(
  title: string,
  artist: string,
  includePlain = false,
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
      plainLyrics?: string
    }>
    if (!Array.isArray(items)) return []
    const out: ExternalLyricCandidatePayload[] = []
    let plainCount = 0
    for (const it of items.slice(0, 8)) {
      if (typeof it?.syncedLyrics === 'string' && it.syncedLyrics.trim()) {
        out.push({
          source: 'lrclib' as const,
          sourceLabel: 'LRCLIB',
          title: String(it.trackName || title),
          artist: String(it.artistName || ''),
          durationSec: Number(it.duration || 0),
          lrc: String(it.syncedLyrics || ''),
          format: 'lrc',
        })
      } else if (includePlain && plainCount < 3 && typeof it?.plainLyrics === 'string' && it.plainLyrics.trim()) {
        plainCount++
        out.push({
          source: 'lrclib' as const,
          sourceLabel: 'LRCLIB',
          title: String(it.trackName || title),
          artist: String(it.artistName || ''),
          durationSec: Number(it.duration || 0),
          lrc: String(it.plainLyrics || ''),
          format: 'plain',
        })
      }
    }
    return out
  } catch {
    return []
  }
}

async function fallbackWebAmll(
  neteaseId: number,
  title: string,
  artist: string,
  durationSec: number,
): Promise<ExternalLyricCandidatePayload[]> {
  if (neteaseId <= 0) return []
  try {
    const res = await fetch(
      `https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/ncm-lyrics/${neteaseId}.ttml`,
    )
    if (!res.ok) return []
    const ttml = await res.text()
    if (!ttml.includes('<tt') || !ttml.includes('<p')) return []
    return [
      {
        source: 'amll',
        sourceLabel: 'AMLL 逐字库',
        title,
        artist,
        durationSec,
        lrc: ttml,
        format: 'ttml',
      },
    ]
  } catch {
    return []
  }
}

export interface ExternalLyricMatch {
  result: LyricScrapeResult
  score: number
}

function evaluateExternalCandidates(
  list: ExternalLyricCandidatePayload[],
  queryPlan: ReturnType<typeof buildTrackQueryPlan>,
  durationSec: number,
  trustedNeteaseId = 0,
  normalizeScript?: (text: string) => string,
): ExternalLyricMatch[] {
  const matches: ExternalLyricMatch[] = []
  for (const cand of list) {
    if (cand.format === 'plain') continue
    const isExactIdAmll = cand.source === 'amll' && trustedNeteaseId > 0
    const candArtists = cand.artist ? [cand.artist] : []
    const baseScore = isExactIdAmll
      ? 96
      : scoreAgainstHypotheses(
          queryPlan.hypotheses,
          durationSec,
          cand.title,
          candArtists,
          cand.durationSec,
          normalizeScript,
        )
    if (baseScore < 52) continue
    const parsed = parseRichLyric(
      cand.lrc,
      cand.format as LyricFormat | undefined,
      cand.tlyric ?? '',
      cand.romalrc ?? '',
    )
    if (!isValidScrapedLines(parsed, false)) continue
    const { bonus, hasWordSync, hasTranslation } = scoreLyricRichness(parsed)
    matches.push({
      score: baseScore + bonus,
      result: {
        lyrics: parsed,
        source: cand.source,
        sourceLabel: cand.sourceLabel,
        hasTranslation,
        hasWordSync,
      },
    })
  }
  matches.sort((a, b) => b.score - a.score)
  return matches
}

export async function fetchExternalLyricCandidates(
  song: Song,
  durationSec: number,
  sources: Pick<LyricScrapeSources, ExternalLyricSourceId>,
): Promise<ExternalLyricMatch[]> {
  if (!hasExternalSources(sources)) return []
  const queryPlan = buildTrackQueryPlan(song)
  const effectiveDurSec =
    getSongDurationMs(song) > 0
      ? Math.round(getSongDurationMs(song) / 1000)
      : Math.round(durationSec)
  const neteaseId = song.id > 0 ? song.id : song.neteaseId && song.neteaseId > 0 ? song.neteaseId : 0
  return fetchExternalMatchesByPlan(queryPlan, effectiveDurSec, sources, neteaseId)
}

function dedupeExternalCandidates(
  list: ExternalLyricCandidatePayload[],
): ExternalLyricCandidatePayload[] {
  const seen = new Set<string>()
  const out: ExternalLyricCandidatePayload[] = []
  for (const item of list) {
    const key = `${item.source}|${item.format ?? ''}|${item.title}|${item.artist}|${item.lrc.length}|${item.lrc.slice(0, 48)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

export async function fetchExternalUncensorData(
  song: Song,
  durationSec: number,
  sources: Pick<LyricScrapeSources, ExternalLyricSourceId>,
): Promise<{ matches: ExternalLyricMatch[]; plainTexts: string[] }> {
  if (!hasExternalSources(sources)) return { matches: [], plainTexts: [] }
  const queryPlan = buildTrackQueryPlan(song)
  const effectiveDurSec =
    getSongDurationMs(song) > 0
      ? Math.round(getSongDurationMs(song) / 1000)
      : Math.round(durationSec)
  const neteaseId = song.id > 0 ? song.id : song.neteaseId && song.neteaseId > 0 ? song.neteaseId : 0
  const { toSimplified, tradTitle, tradArtist } = await loadScriptHelpers(
    queryPlan.searchTitle,
    queryPlan.searchArtist,
  )
  const hasTradVariant =
    sources.lrclib && (tradTitle !== queryPlan.searchTitle || tradArtist !== queryPlan.searchArtist)
  const rawList: ExternalLyricCandidatePayload[] = []

  if (window.electronAPI?.scrapeExternalLyric) {
    const tasks: Array<Promise<{ ok: boolean; candidates: ExternalLyricCandidatePayload[] }>> = [
      window.electronAPI
        .scrapeExternalLyric({
          title: queryPlan.searchTitle,
          artist: queryPlan.searchArtist,
          durationSec: effectiveDurSec,
          neteaseId: neteaseId > 0 ? neteaseId : undefined,
          includePlain: true,
          sources: {
            amll: sources.amll,
            qq: sources.qq,
            kugou: sources.kugou,
            kuwo: sources.kuwo,
            lrclib: sources.lrclib,
            youtube: sources.youtube,
          },
        })
        .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] })),
    ]
    if (hasTradVariant) {
      tasks.push(
        window.electronAPI
          .scrapeExternalLyric({
            title: tradTitle,
            artist: tradArtist,
            durationSec: effectiveDurSec,
            includePlain: true,
            sources: { amll: false, qq: false, kugou: false, kuwo: false, lrclib: true, youtube: false },
          })
          .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] })),
      )
    }
    for (const res of await Promise.all(tasks)) {
      if (Array.isArray(res?.candidates)) rawList.push(...res.candidates)
    }
  } else {
    const tasks: Array<Promise<ExternalLyricCandidatePayload[]>> = []
    if (sources.amll && neteaseId > 0) {
      tasks.push(fallbackWebAmll(neteaseId, queryPlan.searchTitle, queryPlan.searchArtist, effectiveDurSec))
    }
    if (sources.lrclib) {
      tasks.push(fallbackWebLrclib(queryPlan.searchTitle, queryPlan.searchArtist, true))
      if (hasTradVariant) {
        tasks.push(fallbackWebLrclib(tradTitle, tradArtist, true))
      }
    }
    rawList.push(...(await Promise.all(tasks)).flat())
  }

  const deduped = dedupeExternalCandidates(rawList)
  const matches = evaluateExternalCandidates(
    deduped,
    queryPlan,
    effectiveDurSec,
    neteaseId,
    toSimplified,
  )
  const plainTexts = deduped
    .filter((c) => {
      if (c.format !== 'plain' || !c.lrc.trim()) return false
      const score = scoreAgainstHypotheses(
        queryPlan.hypotheses,
        effectiveDurSec,
        c.title,
        c.artist ? [c.artist] : [],
        c.durationSec,
        toSimplified,
      )
      return score >= 52
    })
    .map((c) => c.lrc)
  return { matches, plainTexts }
}

async function fetchExternalMatchesByPlan(
  queryPlan: ReturnType<typeof buildTrackQueryPlan>,
  durationSec: number,
  sources: Pick<LyricScrapeSources, ExternalLyricSourceId>,
  neteaseId = 0,
): Promise<ExternalLyricMatch[]> {
  if (!hasExternalSources(sources)) return []
  const extSources = {
    amll: sources.amll,
    qq: sources.qq,
    kugou: sources.kugou,
    kuwo: sources.kuwo,
    lrclib: sources.lrclib,
    youtube: sources.youtube,
  }
  const { toSimplified, tradTitle, tradArtist } = await loadScriptHelpers(
    queryPlan.searchTitle,
    queryPlan.searchArtist,
  )
  const hasTradVariant =
    sources.lrclib && (tradTitle !== queryPlan.searchTitle || tradArtist !== queryPlan.searchArtist)

  if (window.electronAPI?.scrapeExternalLyric) {
    const res = await window.electronAPI
      .scrapeExternalLyric({
        title: queryPlan.searchTitle,
        artist: queryPlan.searchArtist,
        durationSec,
        neteaseId: neteaseId > 0 ? neteaseId : undefined,
        sources: extSources,
      })
      .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] }))
    const primary = evaluateExternalCandidates(
      Array.isArray(res?.candidates) ? res.candidates : [],
      queryPlan,
      durationSec,
      neteaseId,
      toSimplified,
    )

    const extras: ExternalLyricMatch[] = []
    if ((primary.length === 0 || primary[0].score < 66) && hasTradVariant) {
      const tradRes = await window.electronAPI
        .scrapeExternalLyric({
          title: tradTitle,
          artist: tradArtist,
          durationSec,
          sources: { amll: false, qq: false, kugou: false, kuwo: false, lrclib: true, youtube: false },
        })
        .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] }))
      extras.push(
        ...evaluateExternalCandidates(
          Array.isArray(tradRes?.candidates) ? tradRes.candidates : [],
          queryPlan,
          durationSec,
          0,
          toSimplified,
        ),
      )
    }

    if (
      (primary.length === 0 || primary[0].score < 66) &&
      queryPlan.swappedSearchTitle &&
      queryPlan.swappedSearchArtist
    ) {
      const swappedRes = await window.electronAPI
        .scrapeExternalLyric({
          title: queryPlan.swappedSearchTitle,
          artist: queryPlan.swappedSearchArtist,
          durationSec,
          sources: { ...extSources, amll: false },
        })
        .catch(() => ({ ok: false, candidates: [] as ExternalLyricCandidatePayload[] }))
      extras.push(
        ...evaluateExternalCandidates(
          Array.isArray(swappedRes?.candidates) ? swappedRes.candidates : [],
          queryPlan,
          durationSec,
          0,
          toSimplified,
        ),
      )
    }
    return extras.length > 0 ? [...primary, ...extras].sort((a, b) => b.score - a.score) : primary
  }

  const tasks: Array<Promise<ExternalLyricCandidatePayload[]>> = []
  if (sources.amll && neteaseId > 0) {
    tasks.push(fallbackWebAmll(neteaseId, queryPlan.searchTitle, queryPlan.searchArtist, durationSec))
  }
  if (sources.lrclib) {
    tasks.push(fallbackWebLrclib(queryPlan.searchTitle, queryPlan.searchArtist))
    if (hasTradVariant) {
      tasks.push(fallbackWebLrclib(tradTitle, tradArtist))
    }
  }
  if (tasks.length === 0) return []
  const chunks = dedupeExternalCandidates((await Promise.all(tasks)).flat())
  const primary = evaluateExternalCandidates(chunks, queryPlan, durationSec, neteaseId, toSimplified)
  if (
    primary.length === 0 &&
    sources.lrclib &&
    queryPlan.swappedSearchTitle &&
    queryPlan.swappedSearchArtist
  ) {
    const swappedCands = await fallbackWebLrclib(
      queryPlan.swappedSearchTitle,
      queryPlan.swappedSearchArtist,
    )
    return evaluateExternalCandidates(swappedCands, queryPlan, durationSec, 0, toSimplified)
  }
  return primary
}

async function scrapeFromExternal(
  queryPlan: ReturnType<typeof buildTrackQueryPlan>,
  durationSec: number,
  sources: LyricScrapeSources,
  neteaseId = 0,
): Promise<{ result: LyricScrapeResult; score: number }[]> {
  return fetchExternalMatchesByPlan(queryPlan, durationSec, sources, neteaseId)
}

export async function scrapeLyricsForSong(
  song: Song,
  options: {
    filePath?: string | null
    durationSec?: number
    sources: LyricScrapeSources
    force?: boolean
    preferWordSync?: boolean
    existingLyrics?: LyricLine[]
  },
): Promise<LyricScrapeResult | null> {
  const {
    filePath,
    durationSec = 0,
    sources,
    force = false,
    preferWordSync = false,
    existingLyrics,
  } = options
  if (!hasScrapableSources(sources)) return null

  const queryPlan = buildTrackQueryPlan(song)
  const effectiveDurSec =
    getSongDurationMs(song) > 0
      ? Math.round(getSongDurationMs(song) / 1000)
      : Math.round(durationSec)
  const neteaseId = song.id > 0 ? song.id : song.neteaseId && song.neteaseId > 0 ? song.neteaseId : 0

  const sourceMask = `${Number(sources.local)}${Number(sources.amll)}${Number(sources.netease)}${Number(sources.qq)}${Number(sources.kugou)}${Number(sources.kuwo)}${Number(sources.lrclib)}${Number(sources.youtube)}${Number(preferWordSync)}`
  const cacheKey = `${song.id > 0 ? song.id : filePath || song.name}::${neteaseId}::${queryPlan.searchTitle}::${queryPlan.searchArtist}::${sourceMask}`

  if (!force && scrapeResultCache.has(cacheKey)) {
    const cached = scrapeResultCache.get(cacheKey) ?? null
    if (!cached || !existingLyrics?.length) return cached
    const merged = mergeAuxLyrics(cached.lyrics, existingLyrics)
    return {
      ...cached,
      lyrics: merged,
      hasTranslation: merged.some((line) => Boolean(line.translation?.trim())),
    }
  }

  let localFallback: LyricScrapeResult | null = null
  if (sources.local && filePath && window.electronAPI?.readLocalLrc) {
    const localRes = await window.electronAPI.readLocalLrc(filePath).catch(() => null)
    if (localRes?.ok && localRes.lrc) {
      const parsed = parseRichLyric(localRes.lrc, localRes.format as LyricFormat | undefined)
      if (isValidScrapedLines(parsed, true)) {
        const hasWordSync = isWordSyncedLyrics(parsed)
        const result: LyricScrapeResult = {
          lyrics: parsed,
          source: 'local',
          sourceLabel: hasWordSync ? `本地 ${(localRes.format ?? 'LRC').toUpperCase()}` : '本地 LRC',
          hasTranslation: parsed.some((line) => Boolean(line.translation?.trim())),
          hasWordSync,
        }
        if (hasWordSync || !preferWordSync) {
          scrapeResultCache.set(cacheKey, result)
          return result
        }
        localFallback = result
      }
    }
  }

  // A managed download may keep the original song ID even without embedded lyrics.
  let neteaseIdFallback: LyricScrapeResult | null = null
  if (sources.netease && song.id < 0 && song.neteaseId && song.neteaseId > 0) {
    const data = await getLyric(song.neteaseId).catch(() => null)
    if (data?.pureMusic) return null
    if (data) {
      const lyrics = parseRichLyric(data.lrc, undefined, data.tlyric, data.romalrc, data.yrc)
      if (lyrics.length) {
        const hasWordSync = isWordSyncedLyrics(lyrics)
        const result: LyricScrapeResult = {
          lyrics,
          source: 'netease',
          sourceLabel: '网易云曲库',
          hasTranslation: lyrics.some((line) => Boolean(line.translation?.trim())),
          hasWordSync,
        }
        if (hasWordSync || !preferWordSync) {
          scrapeResultCache.set(cacheKey, result)
          return result
        }
        neteaseIdFallback = result
      }
    }
  }

  const onlineTasks: Array<Promise<Array<{ result: LyricScrapeResult; score: number }>>> = []
  if (sources.netease) {
    onlineTasks.push(
      scrapeFromNetease(song, queryPlan, effectiveDurSec).then((hit) => (hit ? [hit] : [])),
    )
  }
  if (hasExternalSources(sources)) {
    onlineTasks.push(scrapeFromExternal(queryPlan, effectiveDurSec, sources, neteaseId))
  }

  const settled = await Promise.allSettled(onlineTasks)
  const pool: Array<{ result: LyricScrapeResult; score: number }> = []
  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value.length > 0) {
      pool.push(...entry.value)
    }
  }
  pool.sort((a, b) => b.score - a.score)

  let winner: { result: LyricScrapeResult; score: number } | null = null
  if (preferWordSync) {
    winner = pool.find((entry) => entry.result.hasWordSync && entry.score >= 80) ?? null
  } else {
    winner = pool[0] ?? null
  }

  let finalResult = winner?.result ?? localFallback ?? neteaseIdFallback ?? null
  if (finalResult) {
    // Preserve translations/romaji from existing lyrics or other matched candidates when missing.
    let merged = finalResult.lyrics
    const auxSources = [
      ...(existingLyrics?.length ? [existingLyrics] : []),
      ...(neteaseIdFallback?.lyrics ? [neteaseIdFallback.lyrics] : []),
      ...pool.slice(0, 4).map((p) => p.result.lyrics),
    ]
    for (const aux of auxSources) {
      if (aux === finalResult.lyrics) continue
      merged = mergeAuxLyrics(merged, aux)
    }
    finalResult = {
      ...finalResult,
      lyrics: merged,
      hasTranslation: merged.some((line) => Boolean(line.translation?.trim())),
    }
  }
  scrapeResultCache.set(cacheKey, finalResult)
  return finalResult
}
