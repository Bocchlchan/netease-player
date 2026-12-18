interface LyricWord {
  start: number
  duration: number
  text: string
}

export interface LyricLine {
  time: number
  duration?: number
  text: string
  translation?: string
  romaji?: string
  words?: LyricWord[]
}

const TIME_TAG_RE = /\[(\d{2,}):(\d{2})(?:\.(\d{2,3}))?\]/g
const YRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/
const YRC_WORD_RE = /\((\d+),(\d+),\d+\)([^(]*)/g
const NBSP_RE = /[\u00a0\u2007\u202f]/g

export function normalizeLyricSpaces(text: string): string {
  return text.replace(NBSP_RE, ' ')
}

function parseLrc(lrcText: string): LyricLine[] {
  if (!lrcText) return []

  const lines: LyricLine[] = []
  for (const rawLine of lrcText.split('\n')) {
    const matches = [...rawLine.matchAll(TIME_TAG_RE)]
    if (matches.length === 0) continue

    const text = normalizeLyricSpaces(rawLine.replace(TIME_TAG_RE, '')).trim()
    if (!text) continue

    for (const m of matches) {
      const min = Number(m[1])
      const sec = Number(m[2])
      const msRaw = m[3] ?? '0'
      const ms = msRaw.length === 2 ? Number(msRaw) * 10 : Number(msRaw)
      const time = min * 60 + sec + ms / 1000
      lines.push({ time, text })
    }
  }

  return lines.sort((a, b) => a.time - b.time)
}

function parseYrc(yrcText: string): LyricLine[] {
  if (!yrcText) return []
  const lines: LyricLine[] = []

  for (const rawLine of yrcText.split('\n')) {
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

function alignAuxLines(
  baseLines: LyricLine[],
  auxText: string,
  field: 'translation' | 'romaji',
): LyricLine[] {
  if (!auxText || baseLines.length === 0) return baseLines
  const auxLines = parseLrc(auxText)
  if (auxLines.length === 0) return baseLines

  let aIdx = 0
  return baseLines.map((line) => {
    while (aIdx < auxLines.length - 1 && auxLines[aIdx].time < line.time - 0.4) {
      aIdx += 1
    }
    const cand = auxLines[aIdx]
    if (cand && Math.abs(cand.time - line.time) <= 0.45) {
      return { ...line, [field]: cand.text }
    }
    return line
  })
}

export function parseLrcWithTranslation(
  lrcText: string,
  tlyricText = '',
  romalrcText = '',
  yrcText = '',
): LyricLine[] {
  const yrcLines = parseYrc(yrcText)
  let baseLines = yrcLines.length > 0 ? yrcLines : parseLrc(lrcText)
  baseLines = alignAuxLines(baseLines, tlyricText, 'translation')
  baseLines = alignAuxLines(baseLines, romalrcText, 'romaji')
  return baseLines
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
