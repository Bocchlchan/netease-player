import type { LyricLine } from './lyricParser'

const MASK_RUN_RE = /[*＊]{2,}|(?<=[A-Za-z0-9\u4e00-\u9fff])[*＊]+(?=[A-Za-z0-9\u4e00-\u9fff])/
const MASK_SPLIT_RE = /([*＊]+)/
const HAS_CONTENT_RE = /[A-Za-z0-9\u4e00-\u9fff]/
const PUNCT_RE = /[\s,.!?;:'"“”‘’()（）[\]【】\-—–…·、，。！？；：~`]/g

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeText(str: string): string {
  return str
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripForComparison(str: string): string {
  return normalizeText(str).toLowerCase().replace(PUNCT_RE, '')
}

export function isMaskedLyricLine(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || !HAS_CONTENT_RE.test(trimmed)) return false
  return MASK_RUN_RE.test(trimmed)
}

export function hasMaskedLyrics(lyrics: LyricLine[]): boolean {
  return lyrics.some(
    (line) => isMaskedLyricLine(line.text) || (Boolean(line.translation) && isMaskedLyricLine(line.translation!)),
  )
}

export function getMaskedTranslationIndices(lyrics: LyricLine[]): number[] {
  const indices: number[] = []
  for (let i = 0; i < lyrics.length; i++) {
    const tr = lyrics[i]?.translation
    if (tr && isMaskedLyricLine(tr)) indices.push(i)
  }
  return indices
}

export function applyRestoredTranslations(
  lyrics: LyricLine[],
  indices: number[],
  translations: string[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (indices.length === 0 || translations.length === 0) {
    return { lyrics, restoredCount: 0 }
  }
  const updates = new Map<number, string>()
  const limit = Math.min(indices.length, translations.length)
  for (let i = 0; i < limit; i++) {
    const idx = indices[i]
    const next = translations[i]?.trim()
    const orig = lyrics[idx]?.translation?.trim() ?? ''
    if (!next || next === orig || isMaskedLyricLine(next)) continue
    updates.set(idx, next)
  }
  if (updates.size === 0) return { lyrics, restoredCount: 0 }
  const nextLyrics = lyrics.map((line, idx) => {
    const replacement = updates.get(idx)
    return replacement ? { ...line, translation: replacement } : line
  })
  return { lyrics: nextLyrics, restoredCount: updates.size }
}

function buildMaskRegex(origText: string): RegExp | null {
  const normalized = normalizeText(origText)
  if (!normalized) return null
  const parts = normalized.split(MASK_SPLIT_RE)
  if (parts.length < 3) return null
  let pattern = '^\\s*'
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part) continue
    if (/^[*＊]+$/.test(part)) {
      const maxLen = Math.max(10, part.length + 8)
      pattern += `[\\s\\S]{1,${maxLen}}?`
    } else {
      pattern += escapeRegExp(part).replace(/\s+/g, '\\s+')
    }
  }
  pattern += '[,.!?;:，。！？；：~"\']*\\s*$'
  try {
    return new RegExp(pattern, 'i')
  } catch {
    return null
  }
}

function computeMedianOffsetSec(original: LyricLine[], external: LyricLine[]): number {
  const extByKey = new Map<string, number[]>()
  for (const line of external) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text)
    if (key.length < 4) continue
    const list = extByKey.get(key)
    if (list) list.push(line.time)
    else extByKey.set(key, [line.time])
  }

  const diffs: number[] = []
  for (const line of original) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text)
    const times = extByKey.get(key)
    if (!times || times.length === 0) continue
    let bestDiff = Infinity
    for (const extTime of times) {
      const diff = extTime - line.time
      if (Math.abs(diff) < Math.abs(bestDiff)) bestDiff = diff
    }
    if (Math.abs(bestDiff) <= 6) {
      diffs.push(bestDiff)
      if (diffs.length >= 24) break
    }
  }

  if (diffs.length < 2) return 0
  diffs.sort((a, b) => a - b)
  const mid = Math.floor(diffs.length / 2)
  return diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2
}

function computeTokenOverlap(origText: string, extText: string): number {
  const cleanOrig = origText.replace(/[*＊]+/g, ' ').toLowerCase()
  const extLower = normalizeText(extText).toLowerCase()
  const origWords = cleanOrig
    .split(/[^a-z0-9\u4e00-\u9fff']+/i)
    .filter((w) => w.length >= 2 || /[\u4e00-\u9fff]/.test(w))
  if (origWords.length === 0) return 0

  let matched = 0
  for (const w of origWords) {
    if (extLower.includes(w)) matched += 1
  }
  return matched / origWords.length
}

function isReasonableLength(origText: string, extText: string): boolean {
  const origLen = normalizeText(origText).length
  const extLen = normalizeText(extText).length
  if (origLen === 0 || extLen === 0) return false
  return extLen >= Math.max(1, Math.floor(origLen * 0.5)) && extLen <= Math.ceil(origLen * 1.9) + 6
}

export function mergeUncensoredLyrics(
  original: LyricLine[],
  external: LyricLine[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || external.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const offsetSec = computeMedianOffsetSec(original, external)
  let restoredCount = 0

  const nextLyrics = original.map((line) => {
    if (!isMaskedLyricLine(line.text)) return line

    const expectedTime = line.time + offsetSec
    const maskRegex = buildMaskRegex(line.text)

    let bestRegexMatch: { text: string; delta: number } | null = null
    let bestOverlapMatch: { text: string; score: number } | null = null

    for (const candidate of external) {
      const candText = candidate.text.trim()
      if (!candText || isMaskedLyricLine(candText)) continue
      const delta = Math.abs(candidate.time - expectedTime)
      if (delta > 1.8) continue
      if (!isReasonableLength(line.text, candText)) continue

      if (maskRegex && maskRegex.test(normalizeText(candText))) {
        if (!bestRegexMatch || delta < bestRegexMatch.delta) {
          bestRegexMatch = { text: candText, delta }
        }
        continue
      }

      if (delta <= 1.0) {
        const overlap = computeTokenOverlap(line.text, candText)
        if (overlap >= 0.55) {
          const score = overlap * 10 - delta
          if (!bestOverlapMatch || score > bestOverlapMatch.score) {
            bestOverlapMatch = { text: candText, score }
          }
        }
      }
    }

    const replacement = bestRegexMatch?.text ?? bestOverlapMatch?.text
    if (!replacement || replacement === line.text) return line

    restoredCount += 1
    const restored: LyricLine = { ...line, text: replacement }
    delete restored.words
    return restored
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}
