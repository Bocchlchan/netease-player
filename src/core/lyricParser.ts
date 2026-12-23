interface LyricWord {
  start: number
  duration: number
  text: string
}

export type LyricFormat = 'lrc' | 'yrc' | 'krc' | 'qrc' | 'lrcx' | 'ttml'

export interface LyricLine {
  time: number
  duration?: number
  text: string
  translation?: string
  romaji?: string
  words?: LyricWord[]
}

const TIME_TAG_RE = /\[(\d{2,}):(\d{2})(?:\.(\d{2,3}))?\]/g
const ENHANCED_WORD_RE = /<(\d{2,}):(\d{2})(?:\.(\d{2,3}))?>([^<]*)/g
const YRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/
const YRC_WORD_RE = /\((\d+),(\d+),\d+\)(.*?)(?=\(\d+,\d+,\d+\)|$)/g
const KRC_WORD_RE = /<(\d+),(\d+),\d+>([^<]*)/g
const KRC_LANG_RE = /\[language:([A-Za-z0-9+/=\s]+)\]/
const QRC_ATTR_RE = /LyricContent="([\s\S]*?)"/
const QRC_WORD_RE = /(.*?)\((\d{1,7}),(\d{1,6})\)/g
const KUWO_KEY_RE = /^\[kuwo:([0-7]+)\]\s*$/m
const KUWO_LINE_RE = /^\[(\d{1,3}):(\d{2})\.(\d{1,3})\](.*)$/
const KUWO_MARKER_RE = /<(-?\d+),(-?\d+)(?:,-?\d+)?>/g
const TRANSLATION_NOTICE_RE = /^以下歌词翻译由.+提供$/
const NBSP_RE = /[\u00a0\u2007\u202f]/g

function isTranslationNotice(text: string): boolean {
  return TRANSLATION_NOTICE_RE.test(text.trim())
}

export function normalizeLyricSpaces(text: string): string {
  return text.replace(NBSP_RE, ' ')
}

function unescapeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function decodeBase64Utf8(b64: string): string | null {
  try {
    const clean = b64.replace(/\s+/g, '')
    if (!clean) return null
    if (typeof atob === 'function') {
      const bin = atob(clean)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    }
    return null
  } catch {
    return null
  }
}

function parseTimestampSec(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (s.endsWith('ms')) {
    const v = Number(s.slice(0, -2))
    return Number.isFinite(v) && v >= 0 ? v / 1000 : null
  }
  if (s.endsWith('s')) {
    const v = Number(s.slice(0, -1))
    return Number.isFinite(v) && v >= 0 ? v : null
  }
  if (s.endsWith('m')) {
    const v = Number(s.slice(0, -1))
    return Number.isFinite(v) && v >= 0 ? v * 60 : null
  }
  if (s.endsWith('h')) {
    const v = Number(s.slice(0, -1))
    return Number.isFinite(v) && v >= 0 ? v * 3600 : null
  }
  const parts = s.split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return null
}

function parseClockTag(minStr: string, secStr: string, fracStr?: string): number {
  const min = Number(minStr)
  const sec = Number(secStr)
  const frac = fracStr ?? '0'
  const ms = frac.length === 1 ? Number(frac) * 100 : frac.length === 2 ? Number(frac) * 10 : Number(frac.slice(0, 3))
  return min * 60 + sec + ms / 1000
}

function parseLrc(lrcText: string): LyricLine[] {
  if (!lrcText) return []

  const lines: LyricLine[] = []
  for (const rawLine of lrcText.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(TIME_TAG_RE)]
    if (matches.length === 0) continue

    const stripped = rawLine
      .replace(TIME_TAG_RE, '')
      .replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '')
    const text = normalizeLyricSpaces(stripped).trim()
    if (!text) continue

    for (const m of matches) {
      const time = parseClockTag(m[1], m[2], m[3])
      lines.push({ time, text })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseEnhancedLrc(lrcText: string): LyricLine[] {
  if (!lrcText) return []
  const lines: LyricLine[] = []

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(TIME_TAG_RE)]
    if (matches.length === 0) continue
    const body = rawLine.replace(TIME_TAG_RE, '')
    const wordMatches = [...body.matchAll(ENHANCED_WORD_RE)]
    if (wordMatches.length === 0) {
      const text = normalizeLyricSpaces(body).trim()
      if (!text) continue
      for (const m of matches) {
        lines.push({ time: parseClockTag(m[1], m[2], m[3]), text })
      }
      continue
    }

    const rawWords = wordMatches
      .map((wm) => ({
        start: parseClockTag(wm[1], wm[2], wm[3]),
        text: normalizeLyricSpaces(wm[4] ?? ''),
      }))
      .filter((w) => w.text.length > 0)
    const fullText = rawWords.map((w) => w.text).join('').trim()
    if (!fullText) continue

    for (const m of matches) {
      const lineTime = parseClockTag(m[1], m[2], m[3])
      const shift = matches.length > 1 ? lineTime - rawWords[0].start : 0
      const words: LyricWord[] = rawWords.map((w, i) => {
        const nextStart = rawWords[i + 1]?.start
        const dur = nextStart !== undefined && nextStart > w.start ? nextStart - w.start : 0.45
        return {
          start: Math.max(0, w.start + shift),
          duration: Math.max(0.05, Math.min(8, dur)),
          text: w.text,
        }
      })
      lines.push({ time: lineTime, text: fullText, words })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseYrc(yrcText: string): LyricLine[] {
  if (!yrcText) return []
  const lines: LyricLine[] = []

  for (const rawLine of yrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('{')) continue
    const m = trimmed.match(YRC_LINE_RE)
    if (!m) continue
    const lineStart = Number(m[1]) / 1000
    const lineDur = Number(m[2]) / 1000
    const body = m[3] ?? ''

    const words: LyricWord[] = []
    for (const wm of body.matchAll(YRC_WORD_RE)) {
      const start = Number(wm[1]) / 1000
      const duration = Math.max(0.01, Number(wm[2]) / 1000)
      const text = normalizeLyricSpaces(wm[3] ?? '')
      if (text.length > 0) {
        words.push({ start, duration, text })
      }
    }

    const fullText = words.map((w) => w.text).join('').trim()
    if (!fullText) continue
    lines.push({
      time: lineStart,
      duration: lineDur,
      text: fullText,
      words: words.length > 0 ? words : undefined,
    })
  }

  return lines.sort((a, b) => a.time - b.time)
}

function extractKrcAuxLines(krcText: string): { translations: string[]; romajis: string[] } {
  const translations: string[] = []
  const romajis: string[] = []
  const langMatch = KRC_LANG_RE.exec(krcText)
  if (!langMatch) return { translations, romajis }
  const decoded = decodeBase64Utf8(langMatch[1])
  if (!decoded) return { translations, romajis }
  try {
    const parsed = JSON.parse(decoded) as {
      content?: Array<{ type?: number; lyricContent?: unknown[] }>
    }
    const items = Array.isArray(parsed?.content) ? parsed.content : []
    for (const item of items) {
      if (!Array.isArray(item?.lyricContent)) continue
      const mapped = item.lyricContent.map((row) =>
        Array.isArray(row) ? normalizeLyricSpaces(row.map(String).join('')).trim() : '',
      )
      if (item.type === 1 && translations.length === 0) {
        translations.push(...mapped)
      } else if (item.type === 0 && romajis.length === 0) {
        romajis.push(...mapped)
      }
    }
  } catch {
    // Ignore malformed [language:...] metadata.
  }
  return { translations, romajis }
}

function parseKrc(krcText: string): LyricLine[] {
  if (!krcText) return []
  const { translations, romajis } = extractKrcAuxLines(krcText)
  const lines: LyricLine[] = []
  let lineIndex = 0

  for (const rawLine of krcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const m = trimmed.match(YRC_LINE_RE)
    if (!m) continue
    const idx = lineIndex++
    const lineStartMs = Number(m[1])
    const lineDurMs = Number(m[2])
    const body = m[3] ?? ''

    const words: LyricWord[] = []
    for (const wm of body.matchAll(KRC_WORD_RE)) {
      const offsetMs = Number(wm[1])
      const durMs = Number(wm[2])
      const text = normalizeLyricSpaces(wm[3] ?? '')
      if (text.length > 0) {
        words.push({
          start: (lineStartMs + offsetMs) / 1000,
          duration: Math.max(0.01, durMs / 1000),
          text,
        })
      }
    }

    const fullText = words.length > 0
      ? words.map((w) => w.text).join('').trim()
      : normalizeLyricSpaces(body.replace(/<\d+,\d+,\d+>/g, '')).trim()
    if (!fullText) continue

    const rawTr = translations[idx]
    const tr = rawTr && !isTranslationNotice(rawTr) ? rawTr : ''
    const rm = romajis[idx]
    lines.push({
      time: lineStartMs / 1000,
      duration: lineDurMs / 1000,
      text: fullText,
      words: words.length > 0 ? words : undefined,
      ...(tr ? { translation: tr } : {}),
      ...(rm ? { romaji: rm } : {}),
    })
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseQrc(qrcText: string): LyricLine[] {
  if (!qrcText) return []
  const attrMatch = QRC_ATTR_RE.exec(qrcText)
  const payload = attrMatch ? unescapeXmlEntities(attrMatch[1]) : unescapeXmlEntities(qrcText)
  const lines: LyricLine[] = []

  for (const rawLine of payload.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const m = trimmed.match(YRC_LINE_RE)
    if (!m) continue
    const lineStartMs = Number(m[1])
    const lineDurMs = Number(m[2])
    const body = m[3] ?? ''

    const words: LyricWord[] = []
    let cursor = 0
    for (const wm of body.matchAll(QRC_WORD_RE)) {
      const text = normalizeLyricSpaces(wm[1] ?? '')
      const wordStartMs = Number(wm[2])
      const wordDurMs = Number(wm[3])
      cursor = (wm.index ?? 0) + wm[0].length
      if (text.length > 0 && Number.isFinite(wordStartMs) && Number.isFinite(wordDurMs)) {
        words.push({
          start: wordStartMs / 1000,
          duration: Math.max(0.01, wordDurMs / 1000),
          text,
        })
      }
    }
    const trailing = cursor < body.length ? normalizeLyricSpaces(body.slice(cursor)) : ''
    if (trailing && words.length > 0) {
      words[words.length - 1].text += trailing
    }

    const fullText = words.length > 0
      ? words.map((w) => w.text).join('').trim()
      : normalizeLyricSpaces(body.replace(/\(\d+,\d+\)/g, '')).trim()
    if (!fullText) continue

    const validWords =
      words.length > 0 && words[0].start >= lineStartMs / 1000 - 2 && words[0].start <= lineStartMs / 1000 + Math.max(30, lineDurMs / 1000 + 5)
    lines.push({
      time: lineStartMs / 1000,
      duration: lineDurMs / 1000,
      text: fullText,
      words: validWords ? words : undefined,
    })
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseKuwoLrcx(text: string): LyricLine[] {
  if (!text) return []
  const keyMatch = KUWO_KEY_RE.exec(text)
  if (!keyMatch) return parseLrc(text)
  const keyVal = Number.parseInt(keyMatch[1], 8)
  const k1 = Math.floor(keyVal / 10)
  const k2 = keyVal % 10
  if (!k1 || !k2) return parseLrc(text)

  interface KuwoRawEntry {
    timeSec: number
    fullText: string
    words: LyricWord[]
    hasMarkers: boolean
    allZero: boolean
  }

  const rawEntries: KuwoRawEntry[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const m = KUWO_LINE_RE.exec(rawLine.trim())
    if (!m || Number(m[2]) >= 60) continue
    const lineStartMs = parseClockTag(m[1], m[2], m[3]) * 1000
    const body = m[4] ?? ''
    const markers = [...body.matchAll(KUWO_MARKER_RE)]
    if (markers.length === 0) {
      const plain = normalizeLyricSpaces(body).trim()
      if (plain) {
        rawEntries.push({
          timeSec: lineStartMs / 1000,
          fullText: plain,
          words: [],
          hasMarkers: false,
          allZero: false,
        })
      }
      continue
    }

    const allZero = markers.every((mk) => Number(mk[1]) === 0 && Number(mk[2]) === 0)
    const words: LyricWord[] = []
    let invalid = allZero
    for (let i = 0; i < markers.length; i++) {
      const mk = markers[i]
      const a = Number(mk[1])
      const b = Number(mk[2])
      const startOffsetMs = Math.round(Math.abs(a + b) / (2 * k1))
      const durMs = Math.round(Math.abs(a - b) / (2 * k2))
      const textStart = (mk.index ?? 0) + mk[0].length
      const textEnd = markers[i + 1]?.index ?? body.length
      const unitText = normalizeLyricSpaces(body.slice(textStart, textEnd))
      if (!Number.isFinite(startOffsetMs) || !Number.isFinite(durMs) || durMs > 60000) {
        invalid = true
      }
      if (unitText.length > 0) {
        words.push({
          start: (lineStartMs + startOffsetMs) / 1000,
          duration: Math.max(0.01, durMs / 1000),
          text: unitText,
        })
      }
    }

    const fullText = normalizeLyricSpaces(body.replace(KUWO_MARKER_RE, '')).trim()
    rawEntries.push({
      timeSec: lineStartMs / 1000,
      fullText,
      words: !invalid && words.length > 0 ? words : [],
      hasMarkers: true,
      allZero,
    })
  }

  // Bilingual Kuwo lrcx files interleave `<0,0>` translation lines directly after each
  // timed original line (usually stamped at the preceding line's end / next line's start).
  const hasTimedOriginal = rawEntries.some(
    (entry) => entry.hasMarkers && !entry.allZero && entry.words.length > 0,
  )
  const lines: LyricLine[] = []
  for (const entry of rawEntries) {
    if (hasTimedOriginal && entry.hasMarkers && entry.allZero) {
      const prev = lines[lines.length - 1]
      if (prev && entry.fullText && !isTranslationNotice(entry.fullText) && !prev.translation) {
        prev.translation = entry.fullText
        if (prev.duration === undefined && entry.timeSec > prev.time) {
          prev.duration = Math.round((entry.timeSec - prev.time) * 1000) / 1000
        }
      }
      continue
    }
    if (!entry.fullText) continue
    lines.push({
      time: entry.timeSec,
      text: entry.fullText,
      words: entry.words.length > 0 ? entry.words : undefined,
    })
  }

  return lines.sort((a, b) => a.time - b.time)
}

function getXmlAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')
  const m = re.exec(attrs)
  return m ? (m[2] ?? m[3] ?? '') : null
}

function stripTagsAndUnescape(fragment: string): string {
  return normalizeLyricSpaces(unescapeXmlEntities(fragment.replace(/<[^>]+>/g, ''))).trim()
}

function parseTtml(xml: string): LyricLine[] {
  if (!xml) return []
  const lines: LyricLine[] = []
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi
  const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi

  for (const pm of xml.matchAll(pRe)) {
    const attrs = pm[1] ?? ''
    const inner = pm[2] ?? ''
    const beginSec = parseTimestampSec(getXmlAttr(attrs, 'begin') ?? '')
    const endSec = parseTimestampSec(getXmlAttr(attrs, 'end') ?? '')

    const words: LyricWord[] = []
    let preferredTrans = ''
    let fallbackTrans = ''
    let romaji = ''
    let prevEndIdx = 0

    // Walk top-level <span> tags, keeping inter-span whitespace attached to the preceding word.
    let depth = 0
    let spanStartIdx = -1
    let spanAttrs = ''
    let contentStartIdx = -1
    const tagRe = /<(\/?)span\b([^>]*?)(\/?)>/gi

    for (const tm of inner.matchAll(tagRe)) {
      const isClose = tm[1] === '/'
      const isSelfClose = tm[3] === '/'
      const idx = tm.index ?? 0
      const endIdx = idx + tm[0].length

      if (isClose) {
        if (depth === 1 && spanStartIdx >= 0) {
          const spanContent = inner.slice(contentStartIdx, idx)
          const role = (getXmlAttr(spanAttrs, 'ttm:role') ?? '').toLowerCase()
          const lang = (getXmlAttr(spanAttrs, 'xml:lang') ?? '').toLowerCase()
          if (role === 'x-translation') {
            const tr = stripTagsAndUnescape(spanContent)
            if (tr) {
              if (!fallbackTrans) fallbackTrans = tr
              if (!preferredTrans && (lang === 'zh-hans' || lang === 'zh-cn' || lang === 'zh' || lang.startsWith('zh-'))) {
                preferredTrans = tr
              }
            }
          } else if (role === 'x-roman') {
            const rm = stripTagsAndUnescape(spanContent)
            if (rm && !romaji) romaji = rm
          } else if (role !== 'x-bg') {
            const sBegin = parseTimestampSec(getXmlAttr(spanAttrs, 'begin') ?? '')
            const sEnd = parseTimestampSec(getXmlAttr(spanAttrs, 'end') ?? '')
            const gap = inner.slice(prevEndIdx, spanStartIdx)
            if (words.length > 0 && /^\s+$/.test(gap)) {
              words[words.length - 1].text += normalizeLyricSpaces(gap)
            }
            const text = normalizeLyricSpaces(unescapeXmlEntities(spanContent.replace(/<[^>]+>/g, '')))
            if (sBegin !== null && text.length > 0) {
              const dur =
                sEnd !== null && sEnd > sBegin ? Math.round((sEnd - sBegin) * 1000) / 1000 : 0.25
              words.push({
                start: sBegin,
                duration: Math.max(0.01, dur),
                text,
              })
            }
          }
          prevEndIdx = endIdx
          spanStartIdx = -1
        }
        depth = Math.max(0, depth - 1)
      } else if (!isSelfClose) {
        if (depth === 0) {
          spanStartIdx = idx
          spanAttrs = tm[2] ?? ''
          contentStartIdx = endIdx
        }
        depth++
      }
    }

    // Fallback when a <p> has no timed top-level spans (line-synced TTML).
    let text = words.map((w) => w.text).join('').trim()
    if (!text) {
      const cleaned = inner.replace(spanRe, (full, sAttrs: string) => {
        const role = (getXmlAttr(sAttrs, 'ttm:role') ?? '').toLowerCase()
        if (role === 'x-translation' || role === 'x-roman' || role === 'x-bg') return ''
        return full
      })
      text = stripTagsAndUnescape(cleaned)
    }
    if (!text) continue

    const time = beginSec ?? words[0]?.start
    if (time === undefined || time === null) continue
    const duration =
      endSec !== null && endSec > time
        ? Math.round((endSec - time) * 1000) / 1000
        : words.length > 0
          ? Math.max(
              0.1,
              Math.round((words[words.length - 1].start + words[words.length - 1].duration - time) * 1000) / 1000,
            )
          : undefined
    const translation = preferredTrans || fallbackTrans || undefined
    lines.push({
      time,
      ...(duration !== undefined ? { duration } : {}),
      text,
      ...(translation ? { translation } : {}),
      ...(romaji ? { romaji } : {}),
      words: words.length > 0 ? words : undefined,
    })
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseAuxLines(auxText: string): LyricLine[] {
  const trimmed = auxText.trim()
  if (!trimmed) return []
  if (QRC_ATTR_RE.test(trimmed) || /^\[\d+,\d+\].*\(\d+,\d+\)/m.test(trimmed)) {
    const qrc = parseQrc(trimmed)
    if (qrc.length > 0) return qrc
  }
  return parseLrc(trimmed)
}

function alignAuxLines(
  baseLines: LyricLine[],
  auxText: string,
  field: 'translation' | 'romaji',
): LyricLine[] {
  if (!auxText || baseLines.length === 0) return baseLines
  const auxLines = parseAuxLines(auxText)
  if (auxLines.length === 0) return baseLines

  // Both lists are sorted. Consume each match once and reserve a closer match
  // for the following lyric when a translation is missing.
  const distanceMs = (a: LyricLine, b: LyricLine) => Math.round(Math.abs(a.time - b.time) * 1000)
  let aIdx = 0
  let nextIdx = 0
  return baseLines.map((line, i) => {
    if (line[field]) return line
    // Look through simultaneous vocals without discarding equal matches.
    for (let j = aIdx + 1; j < auxLines.length && auxLines[j - 1].time < line.time; j++) {
      if (distanceMs(auxLines[j], line) < distanceMs(auxLines[aIdx], line)) aIdx = j
    }
    const candidate = auxLines[aIdx]
    if (!candidate) return line
    const distance = distanceMs(candidate, line)
    nextIdx = Math.max(nextIdx, i + 1)
    while (baseLines[nextIdx]?.time === line.time) nextIdx++
    const next = baseLines[nextIdx]
    if (distance > 450 || (next && distanceMs(candidate, next) < distance)) return line
    aIdx++
    return { ...line, [field]: candidate.text }
  })
}

function normalizeAlignKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[*＊]+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function transferAuxByTextOrTime(
  targetLines: LyricLine[],
  sourceLines: LyricLine[],
  field: 'translation' | 'romaji',
  maxTimeMs = 1500,
): LyricLine[] {
  const aux = sourceLines.filter((line) => {
    const val = line[field]?.trim()
    return Boolean(val) && !isTranslationNotice(val!)
  })
  if (aux.length === 0) return targetLines

  const used = new Set<number>()
  const byKey = new Map<string, number[]>()
  for (let i = 0; i < aux.length; i++) {
    const key = normalizeAlignKey(aux[i].text)
    if (key.length < 3) continue
    const bucket = byKey.get(key)
    if (bucket) bucket.push(i)
    else byKey.set(key, [i])
  }

  const out = targetLines.slice()

  // Pass 1: exact text-key matches first so nearby unmatched lines cannot steal them.
  for (let t = 0; t < out.length; t++) {
    const line = out[t]
    if (line[field]?.trim()) continue
    const key = normalizeAlignKey(line.text)
    const keyHits = key.length >= 3 ? byKey.get(key) : undefined
    if (!keyHits) continue
    let bestIdx = -1
    let bestDist = Infinity
    for (const idx of keyHits) {
      if (used.has(idx)) continue
      const dist = Math.abs(aux[idx].time - line.time) * 1000
      if (dist <= 6000 && dist < bestDist) {
        bestDist = dist
        bestIdx = idx
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx)
      out[t] = { ...line, [field]: aux[bestIdx][field] }
    }
  }

  // Pass 2: timestamp fallback for remaining lines.
  for (let t = 0; t < out.length; t++) {
    const line = out[t]
    if (line[field]?.trim()) continue
    const lineKey = normalizeAlignKey(line.text)
    let bestIdx = -1
    let bestDist = Infinity
    for (let i = 0; i < aux.length; i++) {
      if (used.has(i)) continue
      const candidateVal = aux[i][field] ?? ''
      if (lineKey.length >= 2 && normalizeAlignKey(candidateVal) === lineKey) continue
      const dist = Math.abs(aux[i].time - line.time) * 1000
      if (dist <= maxTimeMs && dist < bestDist) {
        bestDist = dist
        bestIdx = i
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx)
      out[t] = { ...line, [field]: aux[bestIdx][field] }
    }
  }

  return out
}

function mergeAuxField(
  primary: LyricLine[],
  fallback: LyricLine[],
  field: 'translation' | 'romaji',
): LyricLine[] {
  return transferAuxByTextOrTime(primary, fallback, field, 1200)
}

export function mergeAuxLyrics(primary: LyricLine[], fallback: LyricLine[]): LyricLine[] {
  if (primary.length === 0 || fallback.length === 0) return primary
  let merged = mergeAuxField(primary, fallback, 'translation')
  merged = mergeAuxField(merged, fallback, 'romaji')
  return merged
}

export function isWordSyncedLyrics(lines: LyricLine[]): boolean {
  if (lines.length === 0) return false
  let wordCount = 0
  for (const line of lines) {
    if (line.words && line.words.length > 0) wordCount++
  }
  if (lines.length <= 2) return wordCount > 0
  return wordCount >= 2 && wordCount / lines.length >= 0.25
}

export function parseRichLyric(
  rawText: string,
  format?: LyricFormat,
  tlyricText = '',
  romalrcText = '',
  yrcText = '',
): LyricLine[] {
  let baseLines: LyricLine[] = []
  let usedYrc = false
  if (yrcText) {
    baseLines = parseYrc(yrcText)
    usedYrc = baseLines.length > 0
  }
  if (baseLines.length === 0 && rawText) {
    const trimmed = rawText.trim()
    const fmt =
      format ??
      (trimmed.includes('<tt')
        ? 'ttml'
        : KUWO_KEY_RE.test(trimmed)
          ? 'lrcx'
          : KRC_LANG_RE.test(trimmed) || /^\[\d+,\d+\]<\d+,\d+,\d+>/m.test(trimmed)
            ? 'krc'
            : QRC_ATTR_RE.test(trimmed)
              ? 'qrc'
              : /^\[\d+,\d+\]\(\d+,\d+,\d+\)/m.test(trimmed)
                ? 'yrc'
                : 'lrc')
    if (fmt === 'ttml') baseLines = parseTtml(rawText)
    else if (fmt === 'krc') baseLines = parseKrc(rawText)
    else if (fmt === 'qrc') baseLines = parseQrc(rawText)
    else if (fmt === 'lrcx') baseLines = parseKuwoLrcx(rawText)
    else if (fmt === 'yrc') baseLines = parseYrc(rawText)
    else if (/<\d{2,}:\d{2}(?:\.\d{2,3})?>/.test(rawText)) baseLines = parseEnhancedLrc(rawText)
    else baseLines = parseLrc(rawText)

    // Fall back to line-based LRC if a specialized parser yielded nothing.
    if (baseLines.length === 0 && fmt !== 'lrc') {
      baseLines = parseLrc(rawText)
    }
  }
  // Netease tlyric/romalrc are timestamped against `lrc`, which often drifts >450ms from `yrc`.
  if (usedYrc && rawText && (tlyricText || romalrcText)) {
    let lrcWithAux = parseLrc(rawText)
    if (lrcWithAux.length > 0) {
      lrcWithAux = alignAuxLines(lrcWithAux, tlyricText, 'translation')
      lrcWithAux = alignAuxLines(lrcWithAux, romalrcText, 'romaji')
      baseLines = transferAuxByTextOrTime(baseLines, lrcWithAux, 'translation', 1500)
      baseLines = transferAuxByTextOrTime(baseLines, lrcWithAux, 'romaji', 1500)
    }
  }
  baseLines = alignAuxLines(baseLines, tlyricText, 'translation')
  baseLines = alignAuxLines(baseLines, romalrcText, 'romaji')
  return baseLines
}

export function parseLrcWithTranslation(
  lrcText: string,
  tlyricText = '',
  romalrcText = '',
  yrcText = '',
): LyricLine[] {
  return parseRichLyric(lrcText, undefined, tlyricText, romalrcText, yrcText)
}

export function findActiveLyricIndex(lyrics: LyricLine[], currentTime: number): number {
  if (lyrics.length === 0) return -1
  let lo = 0
  let hi = lyrics.length - 1
  let ans = -1

  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lyrics[mid].time <= currentTime) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}
