import type { LyricLine } from './lyricParser'

const MASK_RUN_RE = /[*＊]{2,}|(?<=[A-Za-z0-9\u4e00-\u9fff])[*＊]+(?=[A-Za-z0-9\u4e00-\u9fff])/
const MASK_SPLIT_RE = /([*＊]+)/
const HAS_CONTENT_RE = /[A-Za-z0-9\u4e00-\u9fff]/
const PUNCT_RE = /[\s,.!?;:'"“”‘’()（）[\]【】\-—–…·、，。！？；：~`]/g
const MASKED_TOKEN_RE = /([A-Za-z][A-Za-z*＊]*[*＊]+[A-Za-z*＊'’]*|[*＊]+[A-Za-z][A-Za-z*＊'’]*)/g

const EXACT_PROFANITY_MAP: Readonly<Record<string, string>> = {
  'f***': 'fuck',
  'f**k': 'fuck',
  'f*ck': 'fuck',
  'f***in': 'fuckin',
  'f****n': 'fuckin',
  'f*****n': 'fuckin',
  "f*****'": "fuckin'",
  "f****n'": "fuckin'",
  'f**kin': 'fuckin',
  'f*ckin': 'fuckin',
  "f**kin'": "fuckin'",
  "f*ckin'": "fuckin'",
  'f******': 'fucking',
  'f*****g': 'fucking',
  'f****ng': 'fucking',
  'f***ing': 'fucking',
  'f**king': 'fucking',
  'f*cking': 'fucking',
  's***': 'shit',
  's**t': 'shit',
  'sh*t': 'shit',
  's*****': 'shitty',
  'b****': 'bitch',
  'b*****': 'bitches',
  'b**ch': 'bitch',
  'b*tch': 'bitch',
  'b***h': 'bitch',
  'b******': 'bitches',
  'b*****s': 'bitches',
  'b**ches': 'bitches',
  'b*tches': 'bitches',
  'n****': 'nigga',
  'n**ga': 'nigga',
  'n*gga': 'nigga',
  'n***a': 'nigga',
  'n*****': 'niggas',
  'n**gas': 'niggas',
  'n*ggas': 'niggas',
  'n***as': 'niggas',
  'n****s': 'niggas',
  'p****': 'pussy',
  'p**sy': 'pussy',
  'p*ssy': 'pussy',
  'a**': 'ass',
  'a******': 'asshole',
  'a**hole': 'asshole',
  'a*shole': 'asshole',
  'w****': 'whore',
  'wh*re': 'whore',
  'c***': 'cunt',
  'c*nt': 'cunt',
  'c*ck': 'cock',
  'd*ck': 'dick',
  'd*mn': 'damn',
  'sl*t': 'slut',
  'b*stard': 'bastard',
  'm***********': 'motherfucker',
  'm*****f*****': 'motherfucker',
  'm****f*****': 'motherfucker',
  'motherf**ker': 'motherfucker',
  'motherf*cker': 'motherfucker',
  'm*therf*cker': 'motherfucker',
  'm*****f******': 'motherfucking',
  "m*****f*****'": "motherfuckin'",
}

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
      const maxLen = Math.max(12, part.length + 10)
      pattern += `[A-Za-z0-9\\u4e00-\\u9fff'’-]{1,${maxLen}}?`
    } else {
      // Allow apostrophe after a mask run (e.g. f*****') to match fuckin', fuckin, or fucking.
      const prevWasMask = i > 0 && /^[*＊]+$/.test(parts[i - 1])
      if (prevWasMask && part.startsWith("'")) {
        const rest = part.slice(1)
        pattern += "['’g]?"
        if (rest) {
          pattern += escapeRegExp(rest)
            .replace(/,/g, ',?')
            .replace(/\s+/g, '\\s+')
        }
      } else {
        pattern += escapeRegExp(part)
          .replace(/'/g, "['’]?")
          .replace(/,/g, ',?')
          .replace(/\s+/g, '\\s+')
      }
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
    if (Math.abs(bestDiff) <= 12) {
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

function preserveCasingAndQuote(original: string, replacement: string): string {
  const usesCurly = original.includes('’')
  let out = usesCurly ? replacement.replace(/'/g, '’') : replacement
  const letters = original.replace(/[^A-Za-z]/g, '')
  if (letters.length > 1 && letters === letters.toUpperCase()) {
    out = out.toUpperCase()
  } else if (original[0] && original[0] >= 'A' && original[0] <= 'Z') {
    out = out[0].toUpperCase() + out.slice(1)
  }
  return out
}

function replaceWordsByMapping(
  words: NonNullable<LyricLine['words']>,
  replacements: Map<string, string>,
): NonNullable<LyricLine['words']> | null {
  let updatedAny = false
  const next = words.map((w) => {
    if (!/[*＊]/.test(w.text)) return w
    const replaced = w.text.replace(MASKED_TOKEN_RE, (tok) => {
      const hit = replacements.get(normalizeText(tok).toLowerCase())
      if (!hit) return tok
      updatedAny = true
      return preserveCasingAndQuote(tok, hit)
    })
    return replaced === w.text ? w : { ...w, text: replaced }
  })
  if (!updatedAny || next.some((w) => /[*＊]/.test(w.text))) return null
  return next
}

function buildLineWithReplacement(line: LyricLine, replacement: string): LyricLine {
  const restored: LyricLine = { ...line, text: replacement }
  if (line.words?.length) {
    const origTokens = normalizeText(line.text).split(/\s+/)
    const nextTokens = normalizeText(replacement).split(/\s+/)
    if (origTokens.length === nextTokens.length) {
      const map = new Map<string, string>()
      for (let i = 0; i < origTokens.length; i++) {
        if (/[*＊]/.test(origTokens[i]) && !/[*＊]/.test(nextTokens[i])) {
          map.set(origTokens[i].toLowerCase(), nextTokens[i])
        }
      }
      const nextWords = map.size > 0 ? replaceWordsByMapping(line.words, map) : null
      if (nextWords) {
        restored.words = nextWords
        return restored
      }
    }
    delete restored.words
  }
  return restored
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
      if (delta > 3.5) continue
      if (!isReasonableLength(line.text, candText)) continue

      if (maskRegex && maskRegex.test(normalizeText(candText))) {
        if (!bestRegexMatch || delta < bestRegexMatch.delta) {
          bestRegexMatch = { text: candText, delta }
        }
        continue
      }

      if (delta <= 2.0) {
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
    return buildLineWithReplacement(line, replacement)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function mergeUncensoredFromPlainTexts(
  original: LyricLine[],
  plainTexts: string[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || plainTexts.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const cleanLines = plainTexts
    .flatMap((doc) => doc.split(/\r?\n/))
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !isMaskedLyricLine(l))
  if (cleanLines.length === 0) return { lyrics: original, restoredCount: 0 }

  let restoredCount = 0
  const nextLyrics = original.map((line, idx) => {
    if (!isMaskedLyricLine(line.text)) return line
    const maskRegex = buildMaskRegex(line.text)
    if (!maskRegex) return line

    const prevKey = idx > 0 ? stripForComparison(original[idx - 1].text) : ''
    const nextKey = idx + 1 < original.length ? stripForComparison(original[idx + 1].text) : ''

    let best: { text: string; score: number } | null = null
    for (let i = 0; i < cleanLines.length; i++) {
      const cand = cleanLines[i]
      if (!isReasonableLength(line.text, cand)) continue
      if (!maskRegex.test(normalizeText(cand))) continue
      let score = 1
      if (prevKey.length >= 4 && i > 0 && stripForComparison(cleanLines[i - 1]) === prevKey) {
        score += 2
      }
      if (nextKey.length >= 4 && i + 1 < cleanLines.length && stripForComparison(cleanLines[i + 1]) === nextKey) {
        score += 2
      }
      if (!best || score > best.score) {
        best = { text: cand, score }
      }
    }
    if (!best || best.text === line.text) return line
    restoredCount += 1
    return buildLineWithReplacement(line, best.text)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function restoreMaskedText(text: string): string {
  if (!text || !/[*＊]/.test(text)) return text
  return text.replace(MASKED_TOKEN_RE, (token) => {
    const key = normalizeText(token).toLowerCase().replace(/＊/g, '*')
    const hit = EXACT_PROFANITY_MAP[key]
    return hit ? preserveCasingAndQuote(token, hit) : token
  })
}

export function restoreMaskedProfanity(
  lyrics: LyricLine[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (lyrics.length === 0) return { lyrics, restoredCount: 0 }

  let restoredCount = 0
  const nextLyrics = lyrics.map((line) => {
    if (!isMaskedLyricLine(line.text)) return line
    const replaced = restoreMaskedText(line.text)
    if (replaced === line.text) return line
    restoredCount += 1
    return buildLineWithReplacement(line, replaced)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : lyrics,
    restoredCount,
  }
}
