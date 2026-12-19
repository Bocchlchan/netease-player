import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'

const BODY_LIMIT = 128 * 1024
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

interface ExternalLyricCandidate {
  source: 'kugou' | 'lrclib'
  sourceLabel: string
  title: string
  artist: string
  durationSec: number
  lrc: string
}

interface BingTranslationItem {
  text: string
  detectedLang: string
}

function jsonResponse(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function checkSameOrigin(
  method: string,
  host: string,
  originHeader: string,
  contentType: string,
  allowDev: boolean,
): Response | null {
  const local = allowDev && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  const expectedOrigin = (local ? 'http://' : 'https://') + host
  if (method !== 'POST') return jsonResponse(405, { error: '只接受 POST 请求' })
  if (!host || originHeader !== expectedOrigin || !/^application\/json(;|$)/i.test(contentType)) {
    return jsonResponse(403, { error: '不允许跨站请求' })
  }
  return null
}

async function readWebBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) throw new Error('Body too large')
  if (!request.body) throw new Error('Empty body')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > BODY_LIMIT) {
      await reader.cancel()
      throw new Error('Body too large')
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return JSON.parse(new TextDecoder().decode(merged))
}

async function readNodeBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (Number(req.headers['content-length']) > BODY_LIMIT) throw new Error('Body too large')
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > BODY_LIMIT) throw new Error('Body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

function unescapeLrcEntities(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function decodeBase64Utf8(b64: string): string | null {
  try {
    const bin = atob(b64.trim())
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  } catch {
    return null
  }
}

async function fetchJson(url: string, timeoutMs = 4800): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'cTunes/1.0.0' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

async function scrapeKugou(
  title: string,
  artist: string,
  durationSec: number,
): Promise<ExternalLyricCandidate[]> {
  const keyword = [title, artist].filter(Boolean).join(' ')
  if (!keyword) return []
  const searchData = (await fetchJson(
    `https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=1&pagesize=8&showtype=1`,
  )) as { data?: { info?: Array<Record<string, unknown>> } } | null
  const list = searchData?.data?.info
  if (!Array.isArray(list)) return []

  const normArtist = artist.toLowerCase().replace(/\s+/g, '')
  const ranked = list
    .filter((item) => typeof item.hash === 'string' && item.hash.length > 0)
    .map((item) => {
      const dur = typeof item.duration === 'number' ? item.duration : 0
      const durPenalty = durationSec > 0 && dur > 0 ? Math.abs(dur - durationSec) : 0
      const singerNorm = String(item.singername ?? '').toLowerCase().replace(/\s+/g, '')
      const songNorm = String(item.songname ?? '').toLowerCase().replace(/\s+/g, '')
      const artistMatched =
        Boolean(normArtist) &&
        (singerNorm.includes(normArtist) ||
          normArtist.includes(singerNorm) ||
          songNorm.includes(normArtist))
      return { item, cost: durPenalty - (artistMatched ? 1000 : 0) }
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 3)

  const results: ExternalLyricCandidate[] = []
  for (const { item } of ranked) {
    const hash = String(item.hash ?? '')
    const durSec = typeof item.duration === 'number' ? item.duration : 0
    const durMs = Math.max(0, Math.round(durSec * 1000))
    const candData = (await fetchJson(
      `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(keyword)}&duration=${durMs}&hash=${encodeURIComponent(hash)}`,
    )) as { candidates?: Array<Record<string, unknown>> } | null
    const cands = candData?.candidates
    if (!Array.isArray(cands)) continue
    for (const cand of cands.slice(0, 2)) {
      const id = String(cand.id ?? '').trim()
      const accesskey = String(cand.accesskey ?? '').trim()
      if (!id || !accesskey) continue
      const dlData = (await fetchJson(
        `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(id)}&accesskey=${encodeURIComponent(accesskey)}&fmt=lrc&charset=utf8`,
      )) as { content?: unknown } | null
      if (typeof dlData?.content !== 'string') continue
      const decoded = decodeBase64Utf8(dlData.content)
      if (!decoded) continue
      const rawLrc = unescapeLrcEntities(decoded)
      if (!rawLrc.trim()) continue
      const candDur = typeof cand.duration === 'number' ? Math.round(cand.duration / 1000) : 0
      results.push({
        source: 'kugou',
        sourceLabel: '酷狗音乐',
        title: String(item.songname ?? cand.song ?? title),
        artist: String(item.singername ?? cand.singer ?? artist),
        durationSec: durSec > 0 ? durSec : candDur,
        lrc: rawLrc,
      })
      break
    }
  }
  return results
}

async function scrapeLrclib(title: string, artist: string): Promise<ExternalLyricCandidate[]> {
  if (!title) return []
  const urls: string[] = []
  if (artist) {
    urls.push(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
    )
  }
  const q = [title, artist].filter(Boolean).join(' ')
  urls.push(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`)

  const seenIds = new Set<number>()
  const results: ExternalLyricCandidate[] = []
  for (const url of urls) {
    const data = await fetchJson(url)
    if (!Array.isArray(data)) continue
    for (const item of data.slice(0, 8) as Array<Record<string, unknown>>) {
      const synced = typeof item.syncedLyrics === 'string' ? item.syncedLyrics : ''
      if (!synced.trim()) continue
      const id = typeof item.id === 'number' ? item.id : 0
      if (id !== 0 && seenIds.has(id)) continue
      if (id !== 0) seenIds.add(id)
      results.push({
        source: 'lrclib',
        sourceLabel: 'LRCLIB',
        title: String(item.trackName ?? title),
        artist: String(item.artistName ?? ''),
        durationSec: typeof item.duration === 'number' ? item.duration : 0,
        lrc: unescapeLrcEntities(synced),
      })
    }
    if (results.length >= 3) break
  }
  return results
}

async function translateChunkBing(
  texts: string[],
  targetLang: string,
): Promise<BingTranslationItem[] | null> {
  try {
    const res = await fetch(
      `https://edge.microsoft.com/translate/translatetext?from=&to=${encodeURIComponent(targetLang)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify(texts),
        signal: AbortSignal.timeout(7000),
      },
    )
    if (!res.ok) return null
    const data = await res.json()
    if (!Array.isArray(data) || data.length !== texts.length) return null
    return data.map((entry: Record<string, unknown>) => {
      const translations = Array.isArray(entry?.translations) ? entry.translations : []
      const first = translations[0] as Record<string, unknown> | undefined
      const detected = entry?.detectedLanguage as Record<string, unknown> | undefined
      return {
        text: typeof first?.text === 'string' ? first.text : '',
        detectedLang: typeof detected?.language === 'string' ? detected.language : '',
      }
    })
  } catch {
    return null
  }
}

async function processTranslate(
  method: string,
  host: string,
  originHeader: string,
  contentType: string,
  readBody: () => Promise<unknown>,
  allowDev: boolean,
): Promise<Response> {
  const denied = checkSameOrigin(method, host, originHeader, contentType, allowDev)
  if (denied) return denied
  const body = (await readBody().catch(() => null)) as Record<string, unknown> | null
  const rawTexts = body?.texts
  if (!Array.isArray(rawTexts) || rawTexts.length > 200 || rawTexts.some((t) => typeof t !== 'string')) {
    return jsonResponse(400, { error: '无效的翻译文本参数' })
  }
  const to = typeof body?.to === 'string' && /^[A-Za-z-]{2,16}$/.test(body.to.trim())
    ? body.to.trim()
    : 'zh-Hans'
  if (rawTexts.length === 0) return jsonResponse(200, { ok: true, items: [] })

  const chunks: string[][] = []
  let cur: string[] = []
  let curChars = 0
  for (const line of rawTexts as string[]) {
    const clipped = line.slice(0, 400)
    if (cur.length >= 35 || (cur.length > 0 && curChars + clipped.length > 2400)) {
      chunks.push(cur)
      cur = []
      curChars = 0
    }
    cur.push(clipped)
    curChars += clipped.length
  }
  if (cur.length > 0) chunks.push(cur)

  const items: BingTranslationItem[] = []
  for (const chunk of chunks) {
    const translated = await translateChunkBing(chunk, to)
    if (!translated) return jsonResponse(200, { ok: false, items: [] })
    items.push(...translated)
  }
  return jsonResponse(200, { ok: true, items })
}

async function processLyricScrape(
  method: string,
  host: string,
  originHeader: string,
  contentType: string,
  readBody: () => Promise<unknown>,
  allowDev: boolean,
): Promise<Response> {
  const denied = checkSameOrigin(method, host, originHeader, contentType, allowDev)
  if (denied) return denied
  const body = (await readBody().catch(() => null)) as Record<string, unknown> | null
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : ''
  const artist = typeof body?.artist === 'string' ? body.artist.trim().slice(0, 200) : ''
  const durationSec =
    typeof body?.durationSec === 'number' && Number.isFinite(body.durationSec)
      ? Math.max(0, Math.min(36000, body.durationSec))
      : 0
  if (!title) return jsonResponse(200, { ok: true, candidates: [] })
  const sources = (body?.sources && typeof body.sources === 'object'
    ? body.sources
    : {}) as Record<string, unknown>
  const useKugou = sources.kugou !== false
  const useLrclib = sources.lrclib !== false
  const [kRes, lRes] = await Promise.all([
    useKugou ? scrapeKugou(title, artist, durationSec) : Promise.resolve([]),
    useLrclib ? scrapeLrclib(title, artist) : Promise.resolve([]),
  ])
  return jsonResponse(200, { ok: true, candidates: [...kRes, ...lRes] })
}

function isAllowedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'http:') parsed.protocol = 'https:'
    if (parsed.protocol !== 'https:') return null
    if (parsed.port || parsed.username || parsed.password) return null
    if (!/(?:^|\.)(?:music\.126\.net|vod\.126\.net|126\.net|127\.net)$/i.test(parsed.hostname)) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function sanitizeDownloadFilename(raw: string): string {
  const withoutCtl = Array.from(raw, (ch) => {
    const code = ch.charCodeAt(0)
    return code < 32 || code === 127 ? ' ' : ch
  }).join('')
  const cleaned = withoutCtl
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
  return cleaned || 'download'
}

function buildContentDisposition(fileName: string): string {
  const safe = sanitizeDownloadFilename(fileName)
  const asciiFallback = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download'
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safe)}`
}

async function processDownload(
  method: string,
  reqUrl: string,
  secFetchSite: string,
): Promise<Response> {
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse(405, { error: '只接受 GET 请求' })
  }
  if (secFetchSite === 'cross-site') {
    return jsonResponse(403, { error: '不允许跨站下载请求' })
  }
  const urlObj = new URL(reqUrl, 'https://ctunes.local')
  const rawTarget = urlObj.searchParams.get('url') ?? ''
  const rawName = urlObj.searchParams.get('name') ?? 'download'
  let target = isAllowedMediaUrl(rawTarget)
  if (!target) {
    return jsonResponse(400, { error: '不支持的下载地址' })
  }

  let upstream: Response | null = null
  for (let hop = 0; hop < 4; hop++) {
    upstream = await fetch(target.toString(), {
      method: method === 'HEAD' ? 'HEAD' : 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://music.163.com/',
      },
      signal: AbortSignal.timeout(30000),
    })
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location')
      if (!location) return jsonResponse(502, { error: '下载重定向无效' })
      const next = isAllowedMediaUrl(new URL(location, target).toString())
      if (!next) return jsonResponse(403, { error: '不允许的重定向目标' })
      target = next
      upstream = null
      continue
    }
    break
  }

  if (!upstream || !upstream.ok) {
    return jsonResponse(upstream?.status === 404 ? 404 : 502, { error: '下载源不可用' })
  }

  const rawContentType = upstream.headers.get('content-type') ?? ''
  const contentType = /^(?:audio|video)\//i.test(rawContentType)
    ? rawContentType
    : 'application/octet-stream'
  const headers = new Headers({
    'Content-Type': contentType,
    'Content-Disposition': buildContentDisposition(rawName),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  const length = upstream.headers.get('content-length')
  if (length && /^\d+$/.test(length)) headers.set('Content-Length', length)
  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: 200,
    headers,
  })
}

async function writeNodeResponse(res: ServerResponse, response: Response): Promise<void> {
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.statusCode = response.status
  res.end(await response.text())
}

export function handleDownloadRequest(request: Request): Promise<Response> {
  return processDownload(
    request.method,
    request.url,
    request.headers.get('sec-fetch-site') ?? '',
  )
}

export async function handleDownload(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const response = await processDownload(
    req.method ?? 'GET',
    req.url ?? '/',
    String(req.headers['sec-fetch-site'] ?? ''),
  )
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.statusCode = response.status
  if (!response.body || req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = Readable.fromWeb(response.body as unknown as NodeWebReadableStream)
  stream.on('error', () => {
    if (!res.destroyed) res.destroy()
  })
  stream.pipe(res)
}

export function handleTranslateRequest(request: Request, allowDev = false): Promise<Response> {
  const host = request.headers.get('host') || new URL(request.url).host
  return processTranslate(
    request.method,
    host,
    request.headers.get('origin') ?? '',
    request.headers.get('content-type') ?? '',
    () => readWebBody(request),
    allowDev,
  )
}

export function handleLyricScrapeRequest(request: Request, allowDev = false): Promise<Response> {
  const host = request.headers.get('host') || new URL(request.url).host
  return processLyricScrape(
    request.method,
    host,
    request.headers.get('origin') ?? '',
    request.headers.get('content-type') ?? '',
    () => readWebBody(request),
    allowDev,
  )
}

export async function handleTranslate(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const response = await processTranslate(
    req.method ?? '',
    req.headers.host ?? '',
    req.headers.origin ?? '',
    req.headers['content-type'] ?? '',
    () => readNodeBody(req),
    !process.env.RENDER,
  )
  await writeNodeResponse(res, response)
}

export async function handleLyricScrape(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const response = await processLyricScrape(
    req.method ?? '',
    req.headers.host ?? '',
    req.headers.origin ?? '',
    req.headers['content-type'] ?? '',
    () => readNodeBody(req),
    !process.env.RENDER,
  )
  await writeNodeResponse(res, response)
}
